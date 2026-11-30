use async_trait::async_trait;
use aws_sdk_elasticloadbalancingv2::{Client, primitives::DateTime, types as aws};
use shared::aws::{AwsClients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        Action, Condition, FixedResponse, HealthCheck, Listener, LoadBalancer, Pair, Redirect,
        Rule, Target, TargetGroup, WeightedGroup, Zone,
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
    let values = (c.path_pattern_config().map(|x| x.values().to_vec()))
        .or_else(|| c.host_header_config().map(|x| x.values().to_vec()))
        .or_else(|| c.http_header_config().map(|x| x.values().to_vec()))
        .or_else(|| c.http_request_method_config().map(|x| x.values().to_vec()))
        .or_else(|| c.source_ip_config().map(|x| x.values().to_vec()))
        .or_else(|| c.query_string_config().map(query))
        .unwrap_or_else(|| c.values().to_vec());
    Condition {
        field: owned(c.field()),
        header: text(c.http_header_config().and_then(|h| h.http_header_name())),
        values,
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
        Ok(found
            .iter()
            .map(|r| Rule {
                arn: owned(r.rule_arn()),
                // "default" for the default rule.
                priority: r.priority().and_then(|p| p.parse().ok()),
                conditions: r.conditions().iter().map(condition).collect(),
                actions: r.actions().iter().map(action).collect(),
            })
            .collect())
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
