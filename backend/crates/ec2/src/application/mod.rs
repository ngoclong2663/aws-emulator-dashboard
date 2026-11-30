//! EC2 use cases: one per file, all methods on [`Ec2UseCases`].

use std::sync::Arc;

use crate::{domain::rules, error::Ec2Error, ports::out::ComputeStore};

mod catalog;
mod change_type;
mod get_console;
mod get_instance;
mod get_template;
mod key_pairs;
mod launch;
mod launch_from_template;
mod list_instances;
mod run_action;

#[derive(Clone)]
pub struct Ec2UseCases {
    store: Arc<dyn ComputeStore>,
}

impl Ec2UseCases {
    pub fn new(store: Arc<dyn ComputeStore>) -> Self {
        Self { store }
    }

    /// What an instance type can run, or an error on the form field when there is no such type.
    async fn architectures_of(&self, instance_type: &str) -> Result<Vec<String>, Ec2Error> {
        self.store.architectures(instance_type).await.map_err(|e| {
            e.or_field(
                "InvalidInstanceType",
                "instanceType",
                "The instance type does not exist",
            )
        })
    }

    async fn require_subnet(&self, id: &str) -> Result<(), Ec2Error> {
        const MISSING: &str = "The subnet does not exist";
        let found = self
            .store
            .subnet_exists(id)
            .await
            .map_err(|e| e.or_field("InvalidSubnetID", "subnetId", MISSING))?;
        if found {
            Ok(())
        } else {
            Err(Ec2Error::field("subnetId", MISSING))
        }
    }
}

fn check_instance_id(id: &str) -> Result<(), Ec2Error> {
    if rules::is_id("i", id) {
        Ok(())
    } else {
        Err(Ec2Error::field("id", "Not an instance ID"))
    }
}

fn check_template_id(id: &str) -> Result<(), Ec2Error> {
    if rules::is_id("lt", id) {
        Ok(())
    } else {
        Err(Ec2Error::field("id", "Not a launch template ID"))
    }
}
