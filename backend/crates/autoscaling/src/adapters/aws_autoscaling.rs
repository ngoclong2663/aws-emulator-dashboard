use async_trait::async_trait;
use aws_sdk_autoscaling::types::{
    AutoScalingGroup, CustomizedMetricSpecification, Instance, InstanceRefresh,
    LaunchTemplateSpecification, LifecycleHook, MetricDimension as AwsDimension, MetricStatistic,
    MetricType, PredefinedMetricSpecification, RefreshPreferences, ScalingPolicy,
    ScheduledUpdateGroupAction, StepAdjustment, TargetTrackingConfiguration,
};
use aws_smithy_types::DateTime;
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        ActivityRecord, CompleteHookInput, CustomMetric, ExecuteInput, Group, GroupInput,
        GroupInstance, Hook, HookInput, MetricDimension, PolicyInput, PolicyKind, PolicyRecord,
        Refresh, RefreshInput, ScheduledAction, ScheduledInput, StandbyInput, Step, Tag,
        TargetTracking, TemplateRef, WarmPool, trigger::js_cmp,
    },
    error::AutoScalingError,
    ports::out::ScalingStore,
};

type R<T> = Result<T, AutoScalingError>;

/// [`ScalingStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsScalingStore {
    aws: AwsClients,
}

impl AwsScalingStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

/// Every page of a call with an SDK paginator.
macro_rules! paginated {
    ($request:expr) => {
        $request
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

fn iso(d: Option<&DateTime>) -> Option<String> {
    d.map(|d| iso_from_nanos(d.as_nanos()))
}

fn text(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn owned(value: Option<&str>) -> Option<String> {
    value.map(str::to_owned)
}

fn instance_of(i: &Instance) -> GroupInstance {
    GroupInstance {
        id: text(i.instance_id()),
        zone: text(i.availability_zone()),
        lifecycle: text(i.lifecycle_state().map(|s| s.as_str())),
        health: text(i.health_status()),
        kind: owned(i.instance_type()),
        template_version: owned(i.launch_template().and_then(|t| t.version())),
        protected_from_scale_in: i.protected_from_scale_in() == Some(true),
    }
}

/// Instances by zone, then ID.
fn instances_of(list: &[Instance]) -> Vec<GroupInstance> {
    let mut out: Vec<GroupInstance> = list.iter().map(instance_of).collect();
    out.sort_by(|a, b| {
        js_cmp(
            &format!("{}{}", a.zone, a.id),
            &format!("{}{}", b.zone, b.id),
        )
    });
    out
}

fn sorted(mut list: Vec<String>) -> Vec<String> {
    list.sort_by(|a, b| js_cmp(a, b));
    list
}

fn group_of(g: &AutoScalingGroup) -> Group {
    let lt = g.launch_template().or_else(|| {
        g.mixed_instances_policy()
            .and_then(|m| m.launch_template())
            .and_then(|t| t.launch_template_specification())
    });
    let mut tags: Vec<Tag> = g
        .tags()
        .iter()
        .map(|t| Tag {
            key: text(t.key()),
            value: text(t.value()),
            propagate: t.propagate_at_launch() == Some(true),
        })
        .collect();
    tags.sort_by(|a, b| js_cmp(&a.key, &b.key));
    Group {
        name: text(g.auto_scaling_group_name()),
        arn: text(g.auto_scaling_group_arn()),
        min: g.min_size().unwrap_or(0),
        desired: g.desired_capacity().unwrap_or(0),
        max: g.max_size().unwrap_or(0),
        instances: instances_of(g.instances()),
        health_check_type: g.health_check_type().unwrap_or("EC2").to_owned(),
        health_check_grace: g.health_check_grace_period().unwrap_or(0),
        default_cooldown: g.default_cooldown().unwrap_or(300),
        template: lt.map(|t| TemplateRef {
            id: text(t.launch_template_id()),
            name: text(t.launch_template_name()),
            version: t.version().unwrap_or("$Default").to_owned(),
        }),
        zones: sorted(g.availability_zones().to_vec()),
        subnet_ids: sorted(
            g.vpc_zone_identifier()
                .unwrap_or_default()
                .split(',')
                .map(|s| shared::zod::js_trim(s).to_owned())
                .filter(|s| !s.is_empty())
                .collect(),
        ),
        target_group_arns: sorted(g.target_group_arns().to_vec()),
        suspended: sorted(
            g.suspended_processes()
                .iter()
                .map(|p| text(p.process_name()))
                .filter(|p| !p.is_empty())
                .collect(),
        ),
        metrics_enabled: !g.enabled_metrics().is_empty(),
        status: owned(g.status()),
        created_at: iso(g.created_time()),
        tags,
    }
}

fn target_of(p: &ScalingPolicy) -> Option<TargetTracking> {
    let c = p.target_tracking_configuration()?;
    let custom = c.customized_metric_specification();
    let math = custom.is_some_and(|m| !m.metrics().is_empty());
    Some(TargetTracking {
        value: c.target_value().unwrap_or(0.0),
        predefined: c
            .predefined_metric_specification()
            .and_then(|s| s.predefined_metric_type())
            .map(|t| t.as_str().to_owned()),
        custom: custom.filter(|_| !math).map(|m| {
            let mut dimensions: Vec<MetricDimension> = m
                .dimensions()
                .iter()
                .map(|d| MetricDimension {
                    name: text(d.name()),
                    value: text(d.value()),
                })
                .collect();
            dimensions.sort_by(|a, b| js_cmp(&a.name, &b.name));
            CustomMetric {
                namespace: text(m.namespace()),
                name: text(m.metric_name()),
                stat: m.statistic().map_or("Average", |s| s.as_str()).to_owned(),
                dimensions,
            }
        }),
        math,
        disable_scale_in: c.disable_scale_in() == Some(true),
    })
}

fn policy_of(p: &ScalingPolicy) -> PolicyRecord {
    PolicyRecord {
        name: text(p.policy_name()),
        arn: text(p.policy_arn()),
        kind: p.policy_type().unwrap_or("SimpleScaling").to_owned(),
        adjustment_type: owned(p.adjustment_type()),
        scaling_adjustment: p.scaling_adjustment(),
        min_adjustment_magnitude: p.min_adjustment_magnitude(),
        cooldown: p.cooldown(),
        warmup: p.estimated_instance_warmup(),
        steps: p
            .step_adjustments()
            .iter()
            .map(|s| Step {
                lower: s.metric_interval_lower_bound(),
                upper: s.metric_interval_upper_bound(),
                adjustment: s.scaling_adjustment().unwrap_or(0),
            })
            .collect(),
        target: target_of(p),
        enabled: p.enabled() != Some(false),
        alarm_names: p.alarms().iter().map(|a| text(a.alarm_name())).collect(),
    }
}

fn scheduled_of(s: &ScheduledUpdateGroupAction) -> ScheduledAction {
    ScheduledAction {
        name: text(s.scheduled_action_name()),
        arn: text(s.scheduled_action_arn()),
        start_time: iso(s.start_time()),
        end_time: iso(s.end_time()),
        recurrence: owned(s.recurrence()),
        time_zone: owned(s.time_zone()),
        min: s.min_size(),
        max: s.max_size(),
        desired: s.desired_capacity(),
    }
}

fn hook_of(h: &LifecycleHook) -> Hook {
    Hook {
        name: text(h.lifecycle_hook_name()),
        transition: text(h.lifecycle_transition()),
        heartbeat_timeout: h.heartbeat_timeout().unwrap_or(3600),
        global_timeout: h.global_timeout().unwrap_or(0),
        default_result: h.default_result().unwrap_or("ABANDON").to_owned(),
        notification_target: owned(h.notification_target_arn()),
        role_arn: owned(h.role_arn()),
    }
}

fn refresh_of(r: &InstanceRefresh) -> Refresh {
    Refresh {
        id: text(r.instance_refresh_id()),
        status: text(r.status().map(|s| s.as_str())),
        percent: r.percentage_complete().unwrap_or(0),
        to_update: r.instances_to_update().unwrap_or(0),
        reason: owned(r.status_reason()),
        started_at: iso(r.start_time()),
        ended_at: iso(r.end_time()),
        min_healthy: r.preferences().and_then(|p| p.min_healthy_percentage()),
        warmup: r.preferences().and_then(|p| p.instance_warmup()),
    }
}

fn template(input: &GroupInput) -> LaunchTemplateSpecification {
    LaunchTemplateSpecification::builder()
        .launch_template_id(&input.template_id)
        .version(&input.template_version)
        .build()
}

/// Milliseconds since the epoch, as `new Date(text)` gives them to the JavaScript SDK.
fn date(millis: Option<i64>) -> Option<DateTime> {
    millis.map(DateTime::from_millis)
}

#[async_trait]
impl ScalingStore for AwsScalingStore {
    async fn groups(&self) -> R<Vec<Group>> {
        let c = self.aws.get().await?;
        let pages = paginated!(c.autoscaling.describe_auto_scaling_groups());
        Ok(pages
            .iter()
            .flat_map(|p| p.auto_scaling_groups())
            .map(group_of)
            .collect())
    }

    async fn group(&self, name: &str) -> R<Option<Group>> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .describe_auto_scaling_groups()
            .auto_scaling_group_names(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.auto_scaling_groups().first().map(group_of))
    }

    async fn policies(&self, group: &str) -> R<Vec<PolicyRecord>> {
        let c = self.aws.get().await?;
        let pages = paginated!(
            c.autoscaling
                .describe_policies()
                .auto_scaling_group_name(group)
        );
        Ok(pages
            .iter()
            .flat_map(|p| p.scaling_policies())
            .map(policy_of)
            .collect())
    }

    async fn scheduled(&self, group: &str) -> R<Vec<ScheduledAction>> {
        let c = self.aws.get().await?;
        let pages = paginated!(
            c.autoscaling
                .describe_scheduled_actions()
                .auto_scaling_group_name(group)
        );
        Ok(pages
            .iter()
            .flat_map(|p| p.scheduled_update_group_actions())
            .map(scheduled_of)
            .collect())
    }

    async fn hooks(&self, group: &str) -> R<Vec<Hook>> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .describe_lifecycle_hooks()
            .auto_scaling_group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.lifecycle_hooks().iter().map(hook_of).collect())
    }

    async fn warm_pool(&self, group: &str) -> R<Option<WarmPool>> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .describe_warm_pool()
            .auto_scaling_group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.warm_pool_configuration().map(|w| WarmPool {
            state: w.pool_state().map_or("Stopped", |s| s.as_str()).to_owned(),
            min: w.min_size().unwrap_or(0),
            max_prepared: w.max_group_prepared_capacity(),
            instances: instances_of(out.instances()),
        }))
    }

    async fn refreshes(&self, group: &str, max: i32) -> R<Vec<Refresh>> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .describe_instance_refreshes()
            .auto_scaling_group_name(group)
            .max_records(max)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.instance_refreshes().iter().map(refresh_of).collect())
    }

    async fn activities(&self, group: &str, max: i32) -> R<Vec<ActivityRecord>> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .describe_scaling_activities()
            .auto_scaling_group_name(group)
            .max_records(max)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .activities()
            .iter()
            .map(|a| ActivityRecord {
                id: text(a.activity_id()),
                status: text(a.status_code().map(|s| s.as_str())),
                description: text(a.description()),
                cause: text(a.cause()),
                message: owned(a.status_message()),
                progress: a.progress(),
                started_at: iso(a.start_time()),
                ended_at: iso(a.end_time()),
            })
            .collect())
    }

    async fn vpc_of(&self, subnet_ids: &[String]) -> R<Option<String>> {
        if subnet_ids.is_empty() {
            return Ok(None);
        }
        let c = self.aws.get().await?;
        match c
            .ec2
            .describe_subnets()
            .set_subnet_ids(Some(subnet_ids.to_vec()))
            .send()
            .await
        {
            Ok(out) => Ok(out
                .subnets()
                .first()
                .and_then(|s| s.vpc_id())
                .map(str::to_owned)),
            Err(e) => {
                let f = aws_failure(e);
                if f.code
                    .as_deref()
                    .is_some_and(|c| c.starts_with("InvalidSubnetID"))
                {
                    Ok(None)
                } else {
                    Err(f.into())
                }
            }
        }
    }

    async fn create_group(&self, input: &GroupInput) -> R<()> {
        let c = self.aws.get().await?;
        let target_groups = Some(input.target_group_arns.clone()).filter(|arns| !arns.is_empty());
        c.autoscaling
            .create_auto_scaling_group()
            .auto_scaling_group_name(&input.name)
            .launch_template(template(input))
            .min_size(input.min)
            .max_size(input.max)
            .desired_capacity(input.desired)
            .vpc_zone_identifier(input.subnet_ids.join(","))
            .health_check_type(&input.health_check_type)
            .health_check_grace_period(input.health_check_grace)
            .set_target_group_arns(target_groups)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn update_group(&self, input: &GroupInput) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .update_auto_scaling_group()
            .auto_scaling_group_name(&input.name)
            .launch_template(template(input))
            .min_size(input.min)
            .max_size(input.max)
            .desired_capacity(input.desired)
            .vpc_zone_identifier(input.subnet_ids.join(","))
            .health_check_type(&input.health_check_type)
            .health_check_grace_period(input.health_check_grace)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn attach_target_groups(&self, group: &str, arns: &[String]) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .attach_load_balancer_target_groups()
            .auto_scaling_group_name(group)
            .set_target_group_arns(Some(arns.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn detach_target_groups(&self, group: &str, arns: &[String]) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .detach_load_balancer_target_groups()
            .auto_scaling_group_name(group)
            .set_target_group_arns(Some(arns.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_group(&self, name: &str, force: bool) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .delete_auto_scaling_group()
            .auto_scaling_group_name(name)
            .force_delete(force)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_capacity(&self, name: &str, desired: i32) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .set_desired_capacity()
            .auto_scaling_group_name(name)
            .desired_capacity(desired)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_processes(&self, name: &str, processes: &[String], suspend: bool) -> R<()> {
        let c = self.aws.get().await?;
        let list = Some(processes.to_vec());
        if suspend {
            c.autoscaling
                .suspend_processes()
                .auto_scaling_group_name(name)
                .set_scaling_processes(list)
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.autoscaling
                .resume_processes()
                .auto_scaling_group_name(name)
                .set_scaling_processes(list)
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn start_refresh(&self, input: &RefreshInput) -> R<String> {
        let c = self.aws.get().await?;
        let preferences = RefreshPreferences::builder()
            .min_healthy_percentage(input.min_healthy_percentage)
            .set_instance_warmup(input.warmup)
            .build();
        let out = c
            .autoscaling
            .start_instance_refresh()
            .auto_scaling_group_name(&input.name)
            .preferences(preferences)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(text(out.instance_refresh_id()))
    }

    async fn cancel_refresh(&self, name: &str) -> R<String> {
        let c = self.aws.get().await?;
        let out = c
            .autoscaling
            .cancel_instance_refresh()
            .auto_scaling_group_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(text(out.instance_refresh_id()))
    }

    async fn set_health(&self, instance_id: &str, healthy: bool) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .set_instance_health()
            .instance_id(instance_id)
            .health_status(if healthy { "Healthy" } else { "Unhealthy" })
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn terminate(&self, instance_id: &str, decrement: bool) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .terminate_instance_in_auto_scaling_group()
            .instance_id(instance_id)
            .should_decrement_desired_capacity(decrement)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn standby(&self, input: &StandbyInput) -> R<()> {
        let c = self.aws.get().await?;
        let ids = Some(input.instance_ids.clone());
        if input.enter {
            c.autoscaling
                .enter_standby()
                .auto_scaling_group_name(&input.group)
                .set_instance_ids(ids)
                .should_decrement_desired_capacity(input.decrement)
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.autoscaling
                .exit_standby()
                .auto_scaling_group_name(&input.group)
                .set_instance_ids(ids)
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn execute_policy(&self, input: &ExecuteInput) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .execute_policy()
            .auto_scaling_group_name(&input.group)
            .policy_name(&input.policy)
            .honor_cooldown(input.honor_cooldown)
            .set_metric_value(input.metric_value)
            .set_breach_threshold(input.breach_threshold)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_policy(&self, input: &PolicyInput) -> R<String> {
        let c = self.aws.get().await?;
        let base = c
            .autoscaling
            .put_scaling_policy()
            .auto_scaling_group_name(&input.group)
            .policy_name(&input.name);
        let percent = |adjustment_type: &str, magnitude: Option<i32>| {
            magnitude.filter(|_| adjustment_type == "PercentChangeInCapacity")
        };
        let request = match &input.kind {
            PolicyKind::TargetTracking {
                target_value,
                predefined,
                custom,
                disable_scale_in,
                warmup,
            } => {
                let config = TargetTrackingConfiguration::builder()
                    .target_value(*target_value)
                    .disable_scale_in(*disable_scale_in)
                    .set_predefined_metric_specification(predefined.as_ref().map(|p| {
                        PredefinedMetricSpecification::builder()
                            .predefined_metric_type(MetricType::from(p.as_str()))
                            .build()
                    }))
                    .set_customized_metric_specification(custom.as_ref().map(|m| {
                        CustomizedMetricSpecification::builder()
                            .namespace(&m.namespace)
                            .metric_name(&m.name)
                            .statistic(MetricStatistic::from(m.stat.as_str()))
                            .set_dimensions(Some(
                                m.dimensions
                                    .iter()
                                    .map(|d| {
                                        AwsDimension::builder()
                                            .name(&d.name)
                                            .value(&d.value)
                                            .build()
                                    })
                                    .collect(),
                            ))
                            .build()
                    }))
                    .build();
                base.policy_type("TargetTrackingScaling")
                    .set_estimated_instance_warmup(*warmup)
                    .target_tracking_configuration(config)
            }
            PolicyKind::Step {
                adjustment_type,
                steps,
                min_adjustment_magnitude,
                warmup,
            } => base
                .policy_type("StepScaling")
                .adjustment_type(adjustment_type)
                .set_min_adjustment_magnitude(percent(adjustment_type, *min_adjustment_magnitude))
                .set_estimated_instance_warmup(*warmup)
                .set_step_adjustments(Some(
                    steps
                        .iter()
                        .map(|s| {
                            StepAdjustment::builder()
                                .set_metric_interval_lower_bound(s.lower)
                                .set_metric_interval_upper_bound(s.upper)
                                .scaling_adjustment(s.adjustment)
                                .build()
                        })
                        .collect(),
                )),
            PolicyKind::Simple {
                adjustment_type,
                scaling_adjustment,
                min_adjustment_magnitude,
                cooldown,
            } => base
                .policy_type("SimpleScaling")
                .adjustment_type(adjustment_type)
                .scaling_adjustment(*scaling_adjustment)
                .set_min_adjustment_magnitude(percent(adjustment_type, *min_adjustment_magnitude))
                .set_cooldown(*cooldown),
        };
        let out = request.send().await.map_err(aws_failure)?;
        Ok(text(out.policy_arn()))
    }

    async fn delete_policy(&self, group: &str, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .delete_policy()
            .auto_scaling_group_name(group)
            .policy_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_scheduled(&self, input: &ScheduledInput) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .put_scheduled_update_group_action()
            .auto_scaling_group_name(&input.group)
            .scheduled_action_name(&input.name)
            .set_start_time(date(input.start_time))
            .set_end_time(date(input.end_time))
            .set_recurrence(input.recurrence.clone())
            .set_time_zone(input.time_zone.clone())
            .set_min_size(input.min)
            .set_max_size(input.max)
            .set_desired_capacity(input.desired)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_scheduled(&self, group: &str, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .delete_scheduled_action()
            .auto_scaling_group_name(group)
            .scheduled_action_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_hook(&self, input: &HookInput) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .put_lifecycle_hook()
            .auto_scaling_group_name(&input.group)
            .lifecycle_hook_name(&input.name)
            .lifecycle_transition(&input.transition)
            .heartbeat_timeout(input.heartbeat_timeout)
            .default_result(&input.default_result)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_hook(&self, group: &str, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .delete_lifecycle_hook()
            .auto_scaling_group_name(group)
            .lifecycle_hook_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn complete_hook(&self, input: &CompleteHookInput) -> R<()> {
        let c = self.aws.get().await?;
        c.autoscaling
            .complete_lifecycle_action()
            .auto_scaling_group_name(&input.group)
            .lifecycle_hook_name(&input.hook)
            .instance_id(&input.instance_id)
            .lifecycle_action_result(&input.result)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}
