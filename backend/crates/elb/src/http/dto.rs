//! Request DTOs. Responses are the domain's read models.

use serde::Deserialize;
use validator::Validate;

use crate::domain::{
    NewAction, NewCondition, NewHealthCheck, NewLoadBalancer, NewTarget, NewTargetGroup,
};

/// ARNs contain "/" and ":", so they travel as `?arn=`.
#[derive(Deserialize, Validate)]
pub struct ArnQuery {
    #[serde(default)]
    pub arn: String,
}

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct FilterQuery {
    #[validate(length(min = 1, message = "Not a VPC ID"))]
    pub vpc: Option<String>,
    #[validate(length(min = 1, message = "Not an instance ID"))]
    pub instance: Option<String>,
}

// Bodies are lenient (text and defaults): the domain's checks name the wrong field.

#[derive(Deserialize)]
pub struct WeightRequest {
    #[serde(default)]
    pub arn: String,
    #[serde(default = "one")]
    pub weight: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ActionRequest {
    #[serde(rename = "type")]
    pub kind: String,
    pub target_groups: Vec<WeightRequest>,
    pub protocol: String,
    pub host: String,
    pub port: String,
    pub path: String,
    pub query: String,
    pub status_code: String,
    pub content_type: String,
    pub body: String,
}

fn one() -> f64 {
    1.0
}

impl Default for ActionRequest {
    fn default() -> Self {
        Self {
            kind: String::new(),
            target_groups: vec![],
            protocol: "#{protocol}".into(),
            host: "#{host}".into(),
            port: "#{port}".into(),
            path: "/#{path}".into(),
            query: "#{query}".into(),
            status_code: String::new(),
            content_type: "text/plain".into(),
            body: String::new(),
        }
    }
}

impl From<ActionRequest> for NewAction {
    fn from(r: ActionRequest) -> Self {
        Self {
            kind: r.kind,
            target_groups: r
                .target_groups
                .into_iter()
                .map(|g| (g.arn, g.weight))
                .collect(),
            protocol: r.protocol,
            host: r.host,
            port: r.port,
            path: r.path,
            query: r.query,
            status_code: r.status_code,
            content_type: r.content_type,
            body: r.body,
        }
    }
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase", default)]
#[derive(Default)]
pub struct CreateLoadBalancerRequest {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub scheme: String,
    pub subnet_ids: Vec<String>,
    pub security_group_ids: Vec<String>,
    pub port: Option<i32>,
    pub action: ActionRequest,
}

impl From<CreateLoadBalancerRequest> for NewLoadBalancer {
    fn from(r: CreateLoadBalancerRequest) -> Self {
        Self {
            name: r.name.trim().to_owned(),
            kind: r.kind,
            scheme: r.scheme,
            subnet_ids: r.subnet_ids,
            security_group_ids: r.security_group_ids,
            port: r.port.unwrap_or_default(),
            action: r.action.into(),
        }
    }
}

#[derive(Deserialize, Validate)]
pub struct ProtectionRequest {
    #[validate(required(message = "enabled is required"))]
    pub enabled: Option<bool>,
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateListenerRequest {
    pub load_balancer_arn: String,
    pub port: Option<i32>,
    pub action: ActionRequest,
}

#[derive(Deserialize, Validate, Default)]
#[serde(default)]
pub struct UpdateListenerRequest {
    pub port: Option<i32>,
    pub action: ActionRequest,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase", default)]
pub struct HealthCheckRequest {
    pub check_protocol: String,
    pub path: String,
    pub matcher: String,
    pub interval: i32,
    pub timeout: i32,
    pub healthy_threshold: i32,
    pub unhealthy_threshold: i32,
}

impl Default for HealthCheckRequest {
    fn default() -> Self {
        Self {
            check_protocol: String::new(),
            path: "/".into(),
            matcher: "200".into(),
            interval: 30,
            timeout: 5,
            healthy_threshold: 5,
            unhealthy_threshold: 2,
        }
    }
}

impl From<HealthCheckRequest> for NewHealthCheck {
    fn from(r: HealthCheckRequest) -> Self {
        Self {
            protocol: r.check_protocol,
            path: r.path,
            matcher: r.matcher,
            interval: r.interval,
            timeout: r.timeout,
            healthy_threshold: r.healthy_threshold,
            unhealthy_threshold: r.unhealthy_threshold,
        }
    }
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateTargetGroupRequest {
    pub name: String,
    pub target_type: String,
    pub protocol: String,
    pub port: Option<i32>,
    pub vpc_id: String,
    #[serde(flatten)]
    pub health_check: HealthCheckRequest,
}

impl From<CreateTargetGroupRequest> for NewTargetGroup {
    fn from(r: CreateTargetGroupRequest) -> Self {
        Self {
            name: r.name.trim().to_owned(),
            target_type: r.target_type,
            protocol: r.protocol,
            port: r.port.unwrap_or_default(),
            vpc_id: r.vpc_id,
            health_check: r.health_check.into(),
        }
    }
}

#[derive(Deserialize)]
pub struct TargetRequest {
    #[serde(default)]
    pub id: String,
    pub port: Option<i32>,
}

#[derive(Deserialize, Validate, Default)]
#[serde(default)]
pub struct TargetsRequest {
    pub targets: Vec<TargetRequest>,
}

impl From<TargetsRequest> for Vec<NewTarget> {
    fn from(r: TargetsRequest) -> Self {
        r.targets
            .into_iter()
            .map(|t| NewTarget {
                id: t.id.trim().to_owned(),
                port: t.port,
            })
            .collect()
    }
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct ConditionRequest {
    pub field: String,
    pub header: String,
    pub values: Vec<String>,
}

pub fn to_conditions(list: Vec<ConditionRequest>) -> Vec<NewCondition> {
    list.into_iter()
        .map(|c| NewCondition {
            field: c.field,
            header: c.header,
            values: c.values,
        })
        .collect()
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateRuleRequest {
    pub listener_arn: String,
    pub priority: Option<i64>,
    pub conditions: Vec<ConditionRequest>,
    pub action: ActionRequest,
}

#[derive(Deserialize, Validate, Default)]
#[serde(default)]
pub struct UpdateRuleRequest {
    pub conditions: Vec<ConditionRequest>,
    pub action: ActionRequest,
}

#[derive(Deserialize, Validate)]
pub struct ListenerQuery {
    #[serde(default)]
    pub listener: String,
}

#[derive(Deserialize, Validate)]
pub struct OrderRequest {
    #[validate(required(message = "order is required"))]
    pub order: Option<Vec<String>>,
}
