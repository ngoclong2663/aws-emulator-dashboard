use async_trait::async_trait;
use aws_sdk_elasticloadbalancingv2::{Client, primitives::DateTime, types as aws};
use shared::aws::{AwsClients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        Action, Condition, FixedResponse, HealthCheck, Listener, ListenerHead, LoadBalancer,
        NewAction, NewCondition, NewHealthCheck, NewLoadBalancer, NewTarget, NewTargetGroup, Pair,
        Redirect, Rule, RuleHead, Target, TargetGroup, WeightedGroup, Zone,
        conditions::split_query,
    },
    error::ElbError,
    ports::out::BalancerStore,
};

type R<T> = Result<T, ElbError>;

/// [`BalancerStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsBalancerStore {
    aws: AwsClients,
}

impl AwsBalancerStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn elb(&self) -> R<Client> {
        Ok(self.aws.get().await?.elb)
    }
}

/// Every item of a paginated call.
macro_rules! all {
    ($request:expr) => {
        $request
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

/// Sends a request and maps its error.
macro_rules! send {
    ($request:expr) => {
        $request.send().await.map_err(aws_failure)?
    };
}

/// Sends a request and explains its error: see [`ElbError::explained`].
macro_rules! explain {
    ($request:expr) => {
        $request
            .send()
            .await
            .map_err(|e| ElbError::from(aws_failure(e)).explained())?
    };
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

/// The emulator sends microseconds. Rounded, like the JavaScript SDK does, and not truncated.
fn millis(date: &DateTime) -> i64 {
    let rounded = (date.as_nanos() + 500_000).div_euclid(1_000_000);
    i64::try_from(rounded).unwrap_or(i64::MAX)
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_millis(millis(d)))
}

fn pair(key: Option<&str>, value: Option<&str>) -> Pair {
    Pair {
        key: owned(key),
        value: owned(value),
    }
}

fn load_balancer(l: &aws::LoadBalancer) -> LoadBalancer {
    LoadBalancer {
        arn: owned(l.load_balancer_arn()),
        name: owned(l.load_balancer_name()),
        kind: owned(l.r#type().map(|t| t.as_str())),
        scheme: owned(l.scheme().map(|s| s.as_str())),
        state: owned(l.state().and_then(|s| s.code()).map(|c| c.as_str())),
        dns_name: owned(l.dns_name()),
        vpc_id: owned(l.vpc_id()),
        created_at: iso(l.created_time()),
        zones: l
            .availability_zones()
            .iter()
            .map(|z| Zone {
                name: owned(z.zone_name()),
                subnet_id: owned(z.subnet_id()),
            })
            .collect(),
        security_group_ids: l.security_groups().to_vec(),
    }
}

fn condition(c: &aws::RuleCondition) -> Condition {
    let query = |q: &aws::QueryStringConditionConfig| {
        q.values()
            .iter()
            .map(|v| match text(v.key()) {
                Some(key) => format!("{key}={}", v.value().unwrap_or_default()),
                None => owned(v.value()),
            })
            .collect()
    };
    let path = c.path_pattern_config();
    let host = c.host_header_config();
    let header = c.http_header_config();
    // Regular expressions come in a list of their own, instead of the values.
    let lists = [
        path.map(|x| x.values().to_vec()),
        host.map(|x| x.values().to_vec()),
        header.map(|x| x.values().to_vec()),
        c.http_request_method_config().map(|x| x.values().to_vec()),
        c.source_ip_config().map(|x| x.values().to_vec()),
        c.query_string_config().map(query),
        Some(c.values().to_vec()),
        path.map(|x| x.regex_values().to_vec()),
        host.map(|x| x.regex_values().to_vec()),
        header.map(|x| x.regex_values().to_vec()),
        Some(c.regex_values().to_vec()),
    ];
    let values = lists
        .into_iter()
        .flatten()
        .find(|list| !list.is_empty())
        .unwrap_or_default();
    Condition {
        field: owned(c.field()),
        header: text(c.http_header_config().and_then(|h| h.http_header_name())),
        values,
        regex: is_regex(c),
    }
}

fn action(a: &aws::Action) -> Action {
    let target_groups = match a.forward_config() {
        Some(f) => f
            .target_groups()
            .iter()
            .map(|g| WeightedGroup {
                arn: owned(g.target_group_arn()),
                weight: g.weight().unwrap_or(1),
            })
            .collect(),
        None => text(a.target_group_arn())
            .map(|arn| WeightedGroup { arn, weight: 1 })
            .into_iter()
            .collect(),
    };
    let or = |value: Option<&str>, default: &str| value.unwrap_or(default).to_owned();
    Action {
        kind: owned(a.r#type().map(|t| t.as_str())),
        target_groups,
        redirect: a.redirect_config().map(|r| Redirect {
            protocol: or(r.protocol(), "#{protocol}"),
            host: or(r.host(), "#{host}"),
            port: or(r.port(), "#{port}"),
            path: or(r.path(), "/#{path}"),
            query: or(r.query(), "#{query}"),
            status_code: owned(r.status_code().map(|s| s.as_str())).replace("HTTP_", ""),
        }),
        fixed_response: a.fixed_response_config().map(|f| FixedResponse {
            status_code: owned(f.status_code()),
            content_type: text(f.content_type()),
            body: text(f.message_body()),
        }),
    }
}

fn is_regex(c: &aws::RuleCondition) -> bool {
    let path = c.path_pattern_config().map(|x| x.regex_values());
    let host = c.host_header_config().map(|x| x.regex_values());
    let header = c.http_header_config().map(|x| x.regex_values());
    [path, host, header, Some(c.regex_values())]
        .into_iter()
        .flatten()
        .any(|list| !list.is_empty())
}

/// A key or a keyless value with "=" in it would read as another pair.
fn is_plain_condition(c: &aws::RuleCondition) -> bool {
    let pairs = c.query_string_config().map_or(&[][..], |q| q.values());
    let plain_query = pairs.iter().all(|v| match text(v.key()) {
        Some(key) => !key.contains('='),
        None => !v.value().unwrap_or_default().contains('='),
    });
    !is_regex(c) && plain_query
}

/// Editing replaces the conditions and the action, so the form must be able to show them
/// completely.
fn is_editable(r: &aws::Rule) -> bool {
    use aws::ActionTypeEnum::{FixedResponse, Forward, Redirect};
    let known = matches!(
        r.actions(),
        [a] if matches!(a.r#type(), Some(Forward | Redirect | FixedResponse))
    );
    let conditions = r.conditions();
    !r.is_default().unwrap_or(false)
        && known
        && r.transforms().is_empty()
        && !conditions.is_empty()
        && conditions.iter().all(is_plain_condition)
}

fn rule(r: &aws::Rule) -> Rule {
    Rule {
        arn: owned(r.rule_arn()),
        // "default" for the default rule.
        priority: r.priority().and_then(|p| p.parse().ok()),
        conditions: r.conditions().iter().map(condition).collect(),
        actions: r.actions().iter().map(action).collect(),
        transforms: r
            .transforms()
            .iter()
            .map(|t| owned(t.r#type().map(|k| k.as_str())))
            .collect(),
        editable: is_editable(r),
    }
}

fn stickiness(a: Option<&aws::Action>) -> Option<(bool, Option<i32>)> {
    a.and_then(|a| a.forward_config())
        .and_then(|f| f.target_group_stickiness_config())
        .map(|s| (s.enabled().unwrap_or(false), s.duration_seconds()))
}

fn to_condition(c: &NewCondition) -> aws::RuleCondition {
    let values = Some(c.values.clone());
    let new = aws::RuleCondition::builder().field(&c.field);
    match c.field.as_str() {
        "path-pattern" => new.path_pattern_config(
            aws::PathPatternConditionConfig::builder()
                .set_values(values)
                .build(),
        ),
        "host-header" => new.host_header_config(
            aws::HostHeaderConditionConfig::builder()
                .set_values(values)
                .build(),
        ),
        "http-header" => new.http_header_config(
            aws::HttpHeaderConditionConfig::builder()
                .http_header_name(&c.header)
                .set_values(values)
                .build(),
        ),
        "http-request-method" => new.http_request_method_config(
            aws::HttpRequestMethodConditionConfig::builder()
                .set_values(values)
                .build(),
        ),
        "source-ip" => new.source_ip_config(
            aws::SourceIpConditionConfig::builder()
                .set_values(values)
                .build(),
        ),
        _ => {
            let pairs = c.values.iter().map(|v| {
                let (key, value) = split_query(v);
                aws::QueryStringKeyValuePair::builder()
                    .set_key(key.map(str::to_owned))
                    .value(value)
                    .build()
            });
            new.query_string_config(
                aws::QueryStringConditionConfig::builder()
                    .set_values(Some(pairs.collect()))
                    .build(),
            )
        }
    }
    .build()
}

fn target_group(g: &aws::TargetGroup) -> TargetGroup {
    TargetGroup {
        arn: owned(g.target_group_arn()),
        name: owned(g.target_group_name()),
        target_type: owned(g.target_type().map(|t| t.as_str())),
        protocol: text(g.protocol().map(|p| p.as_str())),
        port: g.port(),
        vpc_id: text(g.vpc_id()),
        load_balancer_arns: g.load_balancer_arns().to_vec(),
        health_check: HealthCheck {
            enabled: g.health_check_enabled().unwrap_or(false),
            protocol: owned(g.health_check_protocol().map(|p| p.as_str())),
            port: owned(g.health_check_port()),
            path: text(g.health_check_path()),
            matcher: text(g.matcher().and_then(|m| m.http_code())),
            interval: g.health_check_interval_seconds().unwrap_or(0),
            timeout: g.health_check_timeout_seconds().unwrap_or(0),
            healthy_threshold: g.healthy_threshold_count().unwrap_or(0),
            unhealthy_threshold: g.unhealthy_threshold_count().unwrap_or(0),
        },
    }
}

#[async_trait]
impl BalancerStore for AwsBalancerStore {
    async fn load_balancers(&self) -> R<Vec<LoadBalancer>> {
        let found = all!(self.elb().await?.describe_load_balancers());
        Ok(found.iter().map(load_balancer).collect())
    }

    async fn load_balancer(&self, arn: &str) -> R<LoadBalancer> {
        let request = self.elb().await?.describe_load_balancers();
        let out = send!(request.load_balancer_arns(arn));
        out.load_balancers()
            .first()
            .map(load_balancer)
            .ok_or(ElbError::LoadBalancerNotFound)
    }

    async fn load_balancer_attributes(&self, arn: &str) -> R<Vec<Pair>> {
        let request = self.elb().await?.describe_load_balancer_attributes();
        let out = send!(request.load_balancer_arn(arn));
        Ok(out
            .attributes()
            .iter()
            .map(|a| pair(a.key(), a.value()))
            .collect())
    }

    async fn listeners(&self, load_balancer: &str) -> R<Vec<Listener>> {
        let request = self.elb().await?.describe_listeners();
        let found = all!(request.load_balancer_arn(load_balancer));
        Ok(found
            .iter()
            .map(|l| Listener {
                arn: owned(l.listener_arn()),
                protocol: owned(l.protocol().map(|p| p.as_str())),
                port: l.port().unwrap_or(0),
                ssl_policy: text(l.ssl_policy()),
                certificate_arns: l
                    .certificates()
                    .iter()
                    .map(|c| owned(c.certificate_arn()))
                    .collect(),
                rules: vec![],
            })
            .collect())
    }

    async fn rules(&self, listener: &str) -> R<Vec<Rule>> {
        let request = self.elb().await?.describe_rules();
        let found = all!(request.listener_arn(listener));
        Ok(found.iter().map(rule).collect())
    }

    async fn target_groups(&self) -> R<Vec<TargetGroup>> {
        let found = all!(self.elb().await?.describe_target_groups());
        Ok(found.iter().map(target_group).collect())
    }

    async fn target_group(&self, arn: &str) -> R<TargetGroup> {
        let request = self.elb().await?.describe_target_groups();
        let out = send!(request.target_group_arns(arn));
        out.target_groups()
            .first()
            .map(target_group)
            .ok_or(ElbError::TargetGroupNotFound)
    }

    async fn target_group_attributes(&self, arn: &str) -> R<Vec<Pair>> {
        let request = self.elb().await?.describe_target_group_attributes();
        let out = send!(request.target_group_arn(arn));
        Ok(out
            .attributes()
            .iter()
            .map(|a| pair(a.key(), a.value()))
            .collect())
    }

    async fn targets(&self, arn: &str) -> R<Vec<Target>> {
        let request = self.elb().await?.describe_target_health();
        let out = send!(request.target_group_arn(arn));
        Ok(out
            .target_health_descriptions()
            .iter()
            .map(|t| {
                let target = t.target();
                let health = t.target_health();
                Target {
                    id: owned(target.and_then(|x| x.id())),
                    port: target.and_then(|x| x.port()),
                    availability_zone: text(target.and_then(|x| x.availability_zone())),
                    state: owned(health.and_then(|h| h.state()).map(|s| s.as_str())),
                    reason: text(health.and_then(|h| h.reason()).map(|r| r.as_str())),
                    description: text(health.and_then(|h| h.description())),
                }
            })
            .collect())
    }

    async fn tags(&self, arn: &str) -> R<Vec<Pair>> {
        let request = self.elb().await?.describe_tags();
        let out = send!(request.resource_arns(arn));
        Ok(out
            .tag_descriptions()
            .iter()
            .flat_map(|d| d.tags())
            .map(|t| pair(t.key(), t.value()))
            .collect())
    }

    async fn create_load_balancer(&self, new: &NewLoadBalancer) -> R<String> {
        let groups = &new.security_group_ids;
        let request = self
            .elb()
            .await?
            .create_load_balancer()
            .name(&new.name)
            .r#type(new.kind.as_str().into())
            .scheme(new.scheme.as_str().into())
            .set_subnets(Some(new.subnet_ids.clone()))
            .set_security_groups((!groups.is_empty()).then(|| groups.clone()));
        let out = explain!(request);
        Ok(owned(
            out.load_balancers()
                .first()
                .and_then(|l| l.load_balancer_arn()),
        ))
    }

    async fn set_protection(&self, arn: &str, enabled: bool) -> R<()> {
        let attribute = aws::LoadBalancerAttribute::builder()
            .key("deletion_protection.enabled")
            .value(enabled.to_string())
            .build();
        let request = self.elb().await?.modify_load_balancer_attributes();
        send!(request.load_balancer_arn(arn).attributes(attribute));
        Ok(())
    }

    async fn delete_load_balancer(&self, arn: &str) -> R<()> {
        let request = self.elb().await?.delete_load_balancer();
        send!(request.load_balancer_arn(arn));
        Ok(())
    }

    async fn listener(&self, arn: &str) -> R<ListenerHead> {
        let request = self.elb().await?.describe_listeners();
        let out = send!(request.listener_arns(arn));
        let l = out.listeners().first().ok_or(ElbError::ListenerNotFound)?;
        let actions = l.default_actions();
        Ok(ListenerHead {
            load_balancer_arn: owned(l.load_balancer_arn()),
            port: l.port().unwrap_or(0),
            protocol: owned(l.protocol().map(|p| p.as_str())),
            action_kinds: actions
                .iter()
                .map(|a| owned(a.r#type().map(|t| t.as_str())))
                .collect(),
            stickiness: stickiness(actions.first()),
        })
    }

    async fn create_listener(
        &self,
        load_balancer: &LoadBalancer,
        port: i32,
        action: &NewAction,
    ) -> R<String> {
        let network = load_balancer.kind == "network";
        let protocol = if network {
            aws::ProtocolEnum::Tcp
        } else {
            aws::ProtocolEnum::Http
        };
        let request = self
            .elb()
            .await?
            .create_listener()
            .load_balancer_arn(&load_balancer.arn)
            .protocol(protocol)
            .port(port)
            .default_actions(to_action(network, action, None));
        let out = explain!(request);
        Ok(owned(
            out.listeners().first().and_then(|l| l.listener_arn()),
        ))
    }

    async fn update_listener(
        &self,
        arn: &str,
        load_balancer: &LoadBalancer,
        port: i32,
        action: &NewAction,
        stickiness: Option<(bool, Option<i32>)>,
    ) -> R<()> {
        let network = load_balancer.kind == "network";
        let request = self
            .elb()
            .await?
            .modify_listener()
            .listener_arn(arn)
            .port(port)
            .default_actions(to_action(network, action, stickiness));
        explain!(request);
        Ok(())
    }

    async fn delete_listener(&self, arn: &str) -> R<()> {
        send!(self.elb().await?.delete_listener().listener_arn(arn));
        Ok(())
    }

    async fn rule(&self, arn: &str) -> R<RuleHead> {
        let out = send!(self.elb().await?.describe_rules().rule_arns(arn));
        let r = out.rules().first().ok_or(ElbError::RuleNotFound)?;
        Ok(RuleHead {
            rule: rule(r),
            stickiness: stickiness(r.actions().first()),
        })
    }

    async fn create_rule(
        &self,
        listener: &str,
        priority: u32,
        conditions: &[NewCondition],
        action: &NewAction,
    ) -> R<String> {
        let request = self
            .elb()
            .await?
            .create_rule()
            .listener_arn(listener)
            .priority(priority as i32)
            .set_conditions(Some(conditions.iter().map(to_condition).collect()))
            .actions(to_action(false, action, None));
        let out = explain!(request);
        Ok(owned(out.rules().first().and_then(|r| r.rule_arn())))
    }

    async fn update_rule(
        &self,
        arn: &str,
        conditions: &[NewCondition],
        action: &NewAction,
        stickiness: Option<(bool, Option<i32>)>,
    ) -> R<()> {
        let request = self
            .elb()
            .await?
            .modify_rule()
            .rule_arn(arn)
            .set_conditions(Some(conditions.iter().map(to_condition).collect()))
            .actions(to_action(false, action, stickiness));
        explain!(request);
        Ok(())
    }

    async fn delete_rule(&self, arn: &str) -> R<()> {
        send!(self.elb().await?.delete_rule().rule_arn(arn));
        Ok(())
    }

    async fn set_priorities(&self, priorities: &[(String, u32)]) -> R<()> {
        let pairs = priorities.iter().map(|(arn, priority)| {
            aws::RulePriorityPair::builder()
                .rule_arn(arn)
                .priority(*priority as i32)
                .build()
        });
        let request = self.elb().await?.set_rule_priorities();
        explain!(request.set_rule_priorities(Some(pairs.collect())));
        Ok(())
    }

    async fn vpcs_of_groups(&self, arns: &[&str]) -> R<Vec<Option<String>>> {
        let arns = arns.iter().map(|a| (*a).to_owned()).collect();
        let request = self.elb().await?.describe_target_groups();
        let out = explain!(request.set_target_group_arns(Some(arns)));
        Ok(out
            .target_groups()
            .iter()
            .map(|g| text(g.vpc_id()))
            .collect())
    }

    async fn create_target_group(&self, new: &NewTargetGroup) -> R<String> {
        let h = &new.health_check;
        let request = self
            .elb()
            .await?
            .create_target_group()
            .name(&new.name)
            .target_type(new.target_type.as_str().into())
            .protocol(new.protocol.as_str().into())
            .port(new.port)
            .vpc_id(&new.vpc_id)
            .health_check_protocol(h.protocol.as_str().into())
            .health_check_interval_seconds(h.interval)
            .health_check_timeout_seconds(h.timeout)
            .healthy_threshold_count(h.healthy_threshold)
            .unhealthy_threshold_count(h.unhealthy_threshold)
            .set_health_check_path(check_path(h))
            .set_matcher(check_matcher(h));
        let out = explain!(request);
        Ok(owned(
            out.target_groups()
                .first()
                .and_then(|g| g.target_group_arn()),
        ))
    }

    async fn update_health_check(&self, arn: &str, h: &NewHealthCheck) -> R<()> {
        let request = self
            .elb()
            .await?
            .modify_target_group()
            .target_group_arn(arn)
            .health_check_protocol(h.protocol.as_str().into())
            .health_check_interval_seconds(h.interval)
            .health_check_timeout_seconds(h.timeout)
            .healthy_threshold_count(h.healthy_threshold)
            .unhealthy_threshold_count(h.unhealthy_threshold)
            .set_health_check_path(check_path(h))
            .set_matcher(check_matcher(h));
        explain!(request);
        Ok(())
    }

    async fn delete_target_group(&self, arn: &str) -> R<()> {
        explain!(
            self.elb()
                .await?
                .delete_target_group()
                .target_group_arn(arn)
        );
        Ok(())
    }

    async fn register(&self, arn: &str, targets: &[NewTarget]) -> R<()> {
        let request = self.elb().await?.register_targets().target_group_arn(arn);
        let list = targets.iter().map(to_target).collect();
        match request.set_targets(Some(list)).send().await {
            Ok(_) => Ok(()),
            Err(err) => {
                let failure = aws_failure(err);
                match failure.code.as_deref() {
                    Some("ValidationError" | "InvalidTarget") => {
                        Err(ElbError::field("targets", failure.message))
                    }
                    _ => Err(failure.into()),
                }
            }
        }
    }

    async fn deregister(&self, arn: &str, targets: &[NewTarget]) -> R<()> {
        let request = self.elb().await?.deregister_targets().target_group_arn(arn);
        send!(request.set_targets(Some(targets.iter().map(to_target).collect())));
        Ok(())
    }

    async fn vpc_exists(&self, id: &str) -> R<bool> {
        let ec2 = self.aws.get().await?.ec2;
        match ec2.describe_vpcs().vpc_ids(id).send().await {
            Ok(out) => Ok(!out.vpcs().is_empty()),
            Err(err) => {
                let failure = aws_failure(err);
                let code = failure.code.as_deref().unwrap_or("");
                if code.starts_with("InvalidVpcID") {
                    Ok(false)
                } else {
                    Err(failure.into())
                }
            }
        }
    }

    /// A filter, so that a missing ID is simply not found.
    async fn instance_states(&self, ids: &[String]) -> R<Vec<(String, String)>> {
        let filter = aws_sdk_ec2::types::Filter::builder()
            .name("instance-id")
            .set_values(Some(ids.to_vec()))
            .build();
        let ec2 = self.aws.get().await?.ec2;
        let reservations = all!(ec2.describe_instances().filters(filter));
        Ok(reservations
            .iter()
            .flat_map(|r| r.instances())
            .map(|i| {
                let state = i.state().and_then(|s| s.name()).map(|n| n.as_str());
                (owned(i.instance_id()), owned(state))
            })
            .collect())
    }
}

/// A TCP check has no path and no codes.
fn check_path(h: &NewHealthCheck) -> Option<String> {
    (h.protocol != "TCP").then(|| h.path.clone())
}

fn check_matcher(h: &NewHealthCheck) -> Option<aws::Matcher> {
    (h.protocol != "TCP").then(|| aws::Matcher::builder().http_code(&h.matcher).build())
}

fn to_target(t: &NewTarget) -> aws::TargetDescription {
    aws::TargetDescription::builder()
        .id(&t.id)
        .set_port(t.port)
        .build()
}

/// A network load balancer takes the group directly: it has no weighted forward here.
fn to_action(network: bool, a: &NewAction, stickiness: Option<(bool, Option<i32>)>) -> aws::Action {
    let action = aws::Action::builder();
    if network {
        let arn = a.target_groups.first().map(|(arn, _)| arn.clone());
        return action
            .r#type(aws::ActionTypeEnum::Forward)
            .set_target_group_arn(arn)
            .build();
    }
    match a.kind.as_str() {
        "redirect" => {
            let status = if a.status_code == "301" {
                aws::RedirectActionStatusCodeEnum::Http301
            } else {
                aws::RedirectActionStatusCodeEnum::Http302
            };
            let config = aws::RedirectActionConfig::builder()
                .protocol(&a.protocol)
                .host(&a.host)
                .port(&a.port)
                .path(&a.path)
                .query(&a.query)
                .status_code(status)
                .build();
            action
                .r#type(aws::ActionTypeEnum::Redirect)
                .redirect_config(config)
                .build()
        }
        "fixed-response" => {
            let config = aws::FixedResponseActionConfig::builder()
                .status_code(&a.status_code)
                .content_type(&a.content_type)
                .message_body(&a.body)
                .build();
            action
                .r#type(aws::ActionTypeEnum::FixedResponse)
                .fixed_response_config(config)
                .build()
        }
        _ => {
            let groups = a.target_groups.iter().map(|(arn, weight)| {
                aws::TargetGroupTuple::builder()
                    .target_group_arn(arn)
                    .weight(*weight as i32)
                    .build()
            });
            let sticky = stickiness.map(|(enabled, seconds)| {
                aws::TargetGroupStickinessConfig::builder()
                    .enabled(enabled)
                    .set_duration_seconds(seconds)
                    .build()
            });
            let config = aws::ForwardActionConfig::builder()
                .set_target_groups(Some(groups.collect()))
                .set_target_group_stickiness_config(sticky)
                .build();
            action
                .r#type(aws::ActionTypeEnum::Forward)
                .forward_config(config)
                .build()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_to_the_nearest_millisecond() {
        let at = |nanos| millis(&DateTime::from_secs_and_nanos(10, nanos));
        assert_eq!(at(884_680_000), 10_885);
        assert_eq!(at(913_053_000), 10_913);
        assert_eq!(at(999_900_000), 11_000);
        assert_eq!(at(0), 10_000);
    }
}
