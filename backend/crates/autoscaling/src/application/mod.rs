//! Auto Scaling use cases, all methods on [`AutoScalingUseCases`].

use std::sync::Arc;

use crate::{
    domain::Group,
    error::AutoScalingError,
    ports::out::{AlarmSource, ScalingStore},
};

mod cancel_refresh;
mod complete_hook;
mod delete_group;
mod delete_hook;
mod delete_policy;
mod delete_scheduled;
mod execute_policy;
mod get_group;
mod list_groups;
mod policies_of;
mod put_group;
mod put_hook;
mod put_policy;
mod put_scheduled;
mod set_capacity;
mod set_health;
mod set_processes;
mod standby;
mod start_refresh;
mod terminate_instance;

#[derive(Clone)]
pub struct AutoScalingUseCases {
    store: Arc<dyn ScalingStore>,
    alarms: Arc<dyn AlarmSource>,
}

impl AutoScalingUseCases {
    pub fn new(store: Arc<dyn ScalingStore>, alarms: Arc<dyn AlarmSource>) -> Self {
        Self { store, alarms }
    }

    /// The group, or GROUP_NOT_FOUND: DescribeAutoScalingGroups answers an unknown name with an
    /// empty list.
    async fn group_named(&self, name: &str) -> Result<Group, AutoScalingError> {
        self.store
            .group(name)
            .await?
            .ok_or(AutoScalingError::GroupNotFound)
    }
}
