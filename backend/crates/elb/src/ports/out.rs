use async_trait::async_trait;

use crate::{
    domain::{
        Listener, ListenerHead, LoadBalancer, NewAction, NewCondition, NewHealthCheck,
        NewLoadBalancer, NewTarget, NewTargetGroup, Pair, Rule, RuleHead, Target, TargetGroup,
    },
    error::ElbError,
};

type R<T> = Result<T, ElbError>;

/// What the module needs from Elastic Load Balancing. Lists are unsorted.
#[async_trait]
pub trait BalancerStore: Send + Sync + 'static {
    async fn load_balancers(&self) -> R<Vec<LoadBalancer>>;
    async fn load_balancer(&self, arn: &str) -> R<LoadBalancer>;
    async fn load_balancer_attributes(&self, arn: &str) -> R<Vec<Pair>>;
    /// Without their rules.
    async fn listeners(&self, load_balancer: &str) -> R<Vec<Listener>>;
    async fn rules(&self, listener: &str) -> R<Vec<Rule>>;

    async fn target_groups(&self) -> R<Vec<TargetGroup>>;
    async fn target_group(&self, arn: &str) -> R<TargetGroup>;
    async fn target_group_attributes(&self, arn: &str) -> R<Vec<Pair>>;
    async fn targets(&self, arn: &str) -> R<Vec<Target>>;

    async fn tags(&self, arn: &str) -> R<Vec<Pair>>;

    /// Without its listener. Returns the ARN.
    async fn create_load_balancer(&self, new: &NewLoadBalancer) -> R<String>;
    async fn set_protection(&self, arn: &str, enabled: bool) -> R<()>;
    async fn delete_load_balancer(&self, arn: &str) -> R<()>;

    async fn listener(&self, arn: &str) -> R<ListenerHead>;
    /// Returns the ARN.
    async fn create_listener(
        &self,
        load_balancer: &LoadBalancer,
        port: i32,
        action: &NewAction,
    ) -> R<String>;
    async fn update_listener(
        &self,
        arn: &str,
        load_balancer: &LoadBalancer,
        port: i32,
        action: &NewAction,
        stickiness: Option<(bool, Option<i32>)>,
    ) -> R<()>;
    async fn delete_listener(&self, arn: &str) -> R<()>;

    async fn rule(&self, arn: &str) -> R<RuleHead>;
    /// Returns the ARN.
    async fn create_rule(
        &self,
        listener: &str,
        priority: u32,
        conditions: &[NewCondition],
        action: &NewAction,
    ) -> R<String>;
    async fn update_rule(
        &self,
        arn: &str,
        conditions: &[NewCondition],
        action: &NewAction,
        stickiness: Option<(bool, Option<i32>)>,
    ) -> R<()>;
    async fn delete_rule(&self, arn: &str) -> R<()>;
    /// All at once, so rules can swap priorities.
    async fn set_priorities(&self, priorities: &[(String, u32)]) -> R<()>;

    /// The VPC of each group. Fails if one doesn't exist.
    async fn vpcs_of_groups(&self, arns: &[&str]) -> R<Vec<Option<String>>>;
    async fn create_target_group(&self, new: &NewTargetGroup) -> R<String>;
    async fn update_health_check(&self, arn: &str, check: &NewHealthCheck) -> R<()>;
    async fn delete_target_group(&self, arn: &str) -> R<()>;
    async fn register(&self, arn: &str, targets: &[NewTarget]) -> R<()>;
    async fn deregister(&self, arn: &str, targets: &[NewTarget]) -> R<()>;

    async fn vpc_exists(&self, id: &str) -> R<bool>;
    /// (ID, state) of those that exist.
    async fn instance_states(&self, ids: &[String]) -> R<Vec<(String, String)>>;
}
