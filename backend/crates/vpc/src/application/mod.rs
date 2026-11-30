//! VPC use cases: one per file, all methods on [`VpcUseCases`].

use std::{sync::Arc, time::Duration};

use crate::{domain::rules, error::VpcError, ports::out::NetworkStore};

mod create_group;
mod create_internet_gateway;
mod create_route;
mod create_route_table;
mod create_rule;
mod create_subnet;
mod create_vpc;
mod delete_next;
mod delete_resources;
mod get_topology;
mod list_vpcs;
mod list_zones;
mod set_route_table;

#[derive(Clone)]
pub struct VpcUseCases {
    store: Arc<dyn NetworkStore>,
}

impl VpcUseCases {
    pub fn new(store: Arc<dyn NetworkStore>) -> Self {
        Self { store }
    }

    /// Waits for a NAT gateway: about 2 s in the emulator, up to 60 s here.
    async fn wait_for_nat(&self, id: &str, state: &str) -> Result<bool, VpcError> {
        for _ in 0..60 {
            if self.store.nat_state(id).await? == state {
                return Ok(true);
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
        Ok(false)
    }
}

/// IDs come from the URL: checked before they reach EC2.
fn check_id(field: &'static str, prefix: &str, id: &str) -> Result<(), VpcError> {
    if rules::is_id(prefix, id) {
        Ok(())
    } else {
        Err(VpcError::field(field, format!("Not a {prefix} ID")))
    }
}
