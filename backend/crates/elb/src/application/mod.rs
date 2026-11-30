//! Load balancing use cases: one per file, all methods on [`ElbUseCases`].

use std::sync::Arc;

use futures::future::try_join_all;

use crate::{
    domain::{Listener, Pair, rules},
    error::ElbError,
    ports::out::BalancerStore,
};

mod create_load_balancer;
mod create_target_group;
mod delete_load_balancer;
mod delete_target_group;
mod get_load_balancer;
mod get_target_group;
mod list_load_balancers;
mod list_target_groups;
mod listeners;
mod rule_writes;
mod set_protection;
mod targets;
mod update_health_check;

#[derive(Clone)]
pub struct ElbUseCases {
    store: Arc<dyn BalancerStore>,
}

impl ElbUseCases {
    pub fn new(store: Arc<dyn BalancerStore>) -> Self {
        Self { store }
    }

    /// Sorted by port, each with its rules in the order they are tried.
    async fn listeners_of(&self, load_balancer: &str) -> Result<Vec<Listener>, ElbError> {
        let found = self.store.listeners(load_balancer).await?;
        let with_rules = found.into_iter().map(|mut listener| async move {
            listener.rules = self.store.rules(&listener.arn).await?;
            listener
                .rules
                .sort_by_key(|r| r.priority.unwrap_or(u32::MAX));
            Ok::<_, ElbError>(listener)
        });
        let mut listeners = try_join_all(with_rules).await?;
        listeners.sort_by_key(|l| l.port);
        Ok(listeners)
    }
}

fn sorted(mut pairs: Vec<Pair>) -> Vec<Pair> {
    pairs.sort_by(|a, b| a.key.cmp(&b.key));
    pairs
}

fn check(ok: bool, field: &'static str, message: &'static str) -> Result<(), ElbError> {
    if ok {
        Ok(())
    } else {
        Err(ElbError::field(field, message))
    }
}

fn check_load_balancer(arn: &str) -> Result<(), ElbError> {
    let ok = rules::is_load_balancer_arn(arn);
    check(ok, "arn", "Not a load balancer ARN")
}

fn check_target_group(arn: &str) -> Result<(), ElbError> {
    let ok = rules::is_target_group_arn(arn);
    check(ok, "arn", "Not a target group ARN")
}

/// An empty ID means "any".
fn check_vpc(id: &str) -> Result<(), ElbError> {
    check(
        id.is_empty() || rules::is_id("vpc", id),
        "vpc",
        "Not a VPC ID",
    )
}
