use async_trait::async_trait;

use crate::{
    domain::{Listener, LoadBalancer, Pair, Rule, Target, TargetGroup},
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
}
