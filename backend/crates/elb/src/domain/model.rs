//! Read models serialize as they are (camelCase), matching `web/src/features/elb/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pair {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Zone {
    pub name: String,
    pub subnet_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBalancer {
    pub arn: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub scheme: String,
    pub state: String,
    /// In the emulator: 127.0.0.1 and a port inside its container.
    pub dns_name: String,
    pub vpc_id: String,
    pub created_at: Option<String>,
    pub zones: Vec<Zone>,
    pub security_group_ids: Vec<String>,
}

impl LoadBalancer {
    /// A stable order for what AWS returns in any order.
    pub fn tidy(&mut self) {
        self.zones.sort();
        self.security_group_ids.sort();
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Condition {
    pub field: String,
    /// The header's name, for http-header.
    pub header: Option<String>,
    /// Any of them matches.
    pub values: Vec<String>,
    /// The values are regular expressions.
    pub regex: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct WeightedGroup {
    pub arn: String,
    pub weight: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Redirect {
    pub protocol: String,
    pub host: String,
    pub port: String,
    pub path: String,
    pub query: String,
    pub status_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FixedResponse {
    pub status_code: String,
    pub content_type: Option<String>,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    #[serde(rename = "type")]
    pub kind: String,
    pub target_groups: Vec<WeightedGroup>,
    pub redirect: Option<Redirect>,
    pub fixed_response: Option<FixedResponse>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Rule {
    pub arn: String,
    /// None: the default rule, tried last.
    pub priority: Option<u32>,
    pub conditions: Vec<Condition>,
    pub actions: Vec<Action>,
    /// What changes before the action.
    pub transforms: Vec<String>,
    /// False for the default rule (edited with its listener), and for what the form can't show
    /// completely.
    pub editable: bool,
}

/// Rules come in the order they are tried.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listener {
    pub arn: String,
    pub protocol: String,
    pub port: i32,
    pub ssl_policy: Option<String>,
    pub certificate_arns: Vec<String>,
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBalancerDetails {
    #[serde(flatten)]
    pub load_balancer: LoadBalancer,
    pub deletion_protection: bool,
    /// Sorted by port.
    pub listeners: Vec<Listener>,
    pub attributes: Vec<Pair>,
    pub tags: Vec<Pair>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheck {
    pub enabled: bool,
    pub protocol: String,
    pub port: String,
    pub path: Option<String>,
    pub matcher: Option<String>,
    pub interval: i32,
    pub timeout: i32,
    pub healthy_threshold: i32,
    pub unhealthy_threshold: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetGroup {
    pub arn: String,
    pub name: String,
    pub target_type: String,
    pub protocol: Option<String>,
    pub port: Option<i32>,
    pub vpc_id: Option<String>,
    pub load_balancer_arns: Vec<String>,
    pub health_check: HealthCheck,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub id: String,
    pub port: Option<i32>,
    pub availability_zone: Option<String>,
    pub state: String,
    pub reason: Option<String>,
    pub description: Option<String>,
}

/// A rule that forwards to a target group.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Use {
    pub load_balancer_arn: String,
    pub listener_arn: String,
    pub protocol: String,
    pub port: i32,
    pub priority: Option<u32>,
    pub weight: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetGroupDetails {
    #[serde(flatten)]
    pub group: TargetGroup,
    pub targets: Vec<Target>,
    pub used_by: Vec<Use>,
    pub attributes: Vec<Pair>,
    pub tags: Vec<Pair>,
}

// --- What the write side takes

/// One shape for every kind of action; what a kind doesn't use is ignored.
#[derive(Debug, Clone)]
pub struct NewAction {
    pub kind: String,
    pub target_groups: Vec<(String, f64)>,
    pub protocol: String,
    pub host: String,
    pub port: String,
    pub path: String,
    pub query: String,
    pub status_code: String,
    pub content_type: String,
    pub body: String,
}

#[derive(Debug, Clone)]
pub struct NewLoadBalancer {
    pub name: String,
    pub kind: String,
    pub scheme: String,
    pub subnet_ids: Vec<String>,
    pub security_group_ids: Vec<String>,
    pub port: i32,
    pub action: NewAction,
}

#[derive(Debug, Clone)]
pub struct NewHealthCheck {
    pub protocol: String,
    pub path: String,
    pub matcher: String,
    pub interval: i32,
    pub timeout: i32,
    pub healthy_threshold: i32,
    pub unhealthy_threshold: i32,
}

#[derive(Debug, Clone)]
pub struct NewTargetGroup {
    pub name: String,
    pub target_type: String,
    pub protocol: String,
    pub port: i32,
    pub vpc_id: String,
    pub health_check: NewHealthCheck,
}

/// Port None: the group's own port.
#[derive(Debug, Clone)]
pub struct NewTarget {
    pub id: String,
    pub port: Option<i32>,
}

/// A listener as the write side needs it.
#[derive(Debug, Clone)]
pub struct ListenerHead {
    pub load_balancer_arn: String,
    pub port: i32,
    pub protocol: String,
    pub action_kinds: Vec<String>,
    /// (enabled, seconds), kept by an edit: it isn't on the form.
    pub stickiness: Option<(bool, Option<i32>)>,
}

/// Query strings read "key=value", or "value" for any key.
#[derive(Debug, Clone)]
pub struct NewCondition {
    pub field: String,
    /// The header's name, for http-header.
    pub header: String,
    pub values: Vec<String>,
}

/// A rule as the write side needs it.
#[derive(Debug, Clone)]
pub struct RuleHead {
    pub rule: Rule,
    /// (enabled, seconds), kept by an edit: it isn't on the form.
    pub stickiness: Option<(bool, Option<i32>)>,
}
