use serde_json::json;

use super::VpcUseCases;
use crate::{
    domain::{DeleteStep, Deleted, Direction, NatGateway, SecurityGroup},
    error::VpcError,
};

fn step(kind: &'static str, ids: impl IntoIterator<Item = String>) -> DeleteStep {
    DeleteStep {
        deleted: ids.into_iter().map(|id| Deleted { kind, id }).collect(),
        done: false,
    }
}

impl VpcUseCases {
    /// Deletes the next layer of a VPC, so the console can show progress and a stopped delete can
    /// resume. Order: endpoints, NAT gateways (and their Elastic IPs), route tables, security
    /// groups, internet gateways, subnets, network ACLs, the VPC. The default VPC, and a VPC with
    /// instances or other attached resources, are refused before anything is touched.
    #[tracing::instrument(skip(self))]
    pub async fn delete_next(&self, id: &str) -> Result<DeleteStep, VpcError> {
        let t = self.get_topology(id).await?;
        if t.vpc.is_default {
            return Err(VpcError::conflict(
                "DEFAULT_VPC",
                "The default VPC can't be deleted here",
            ));
        }
        if !t.instances.is_empty() {
            let ids: Vec<&str> = t.instances.iter().map(|i| i.id.as_str()).collect();
            return Err(VpcError::Conflict {
                code: "DEPENDENCY_VIOLATION",
                message: format!(
                    "Terminate the instances in this VPC first: {}",
                    ids.join(", ")
                ),
                details: Some(json!({ "instances": ids })),
            });
        }

        if !t.blockers.is_empty() {
            let found: Vec<_> = t
                .blockers
                .iter()
                .map(|b| json!({ "id": b.id, "kind": b.kind }))
                .collect();
            let mut names: Vec<&str> = Vec::new();
            for b in &t.blockers {
                let name = if b.description.is_empty() {
                    b.id.as_str()
                } else {
                    b.description.as_str()
                };
                if !names.contains(&name) {
                    names.push(name);
                }
            }
            return Err(VpcError::Conflict {
                code: "DEPENDENCY_VIOLATION",
                message: format!(
                    "Delete what still uses this VPC first: {}",
                    names.join(", ")
                ),
                details: Some(json!({ "blockers": found })),
            });
        }

        if !t.endpoints.is_empty() {
            let ids: Vec<String> = t.endpoints.into_iter().map(|e| e.id).collect();
            self.store.delete_endpoints(&ids).await?;
            return Ok(step("Endpoint", ids));
        }
        if let Some(nat) = t.nat_gateways.first() {
            return self.delete_nat(nat).await;
        }
        let tables: Vec<_> = t.route_tables.iter().filter(|r| !r.main).collect();
        if !tables.is_empty() {
            for table in &tables {
                for subnet in &table.subnet_ids {
                    self.set_route_table(subnet, None).await?;
                }
                self.store.delete_route_table(&table.id).await?;
            }
            return Ok(step("Route table", tables.iter().map(|r| r.id.clone())));
        }
        if t.security_groups.iter().any(|g| !g.is_default) {
            return self.delete_groups(&t.security_groups).await;
        }
        if !t.internet_gateways.is_empty() {
            for gateway in &t.internet_gateways {
                self.store.delete_internet_gateway(id, &gateway.id).await?;
            }
            return Ok(step(
                "Internet gateway",
                t.internet_gateways.into_iter().map(|g| g.id),
            ));
        }
        if !t.subnets.is_empty() {
            for subnet in &t.subnets {
                self.store.delete_subnet(&subnet.id).await?;
            }
            return Ok(step("Subnet", t.subnets.into_iter().map(|s| s.id)));
        }
        let acls: Vec<_> = t.network_acls.iter().filter(|a| !a.is_default).collect();
        if !acls.is_empty() {
            for acl in &acls {
                self.store.delete_network_acl(&acl.id).await?;
            }
            return Ok(step("Network ACL", acls.iter().map(|a| a.id.clone())));
        }
        self.store.delete_vpc(id).await?;
        Ok(DeleteStep {
            done: true,
            ..step("VPC", [id.to_owned()])
        })
    }

    /// Deletes a NAT gateway, waits until it's gone, then releases the Elastic IPs it used.
    async fn delete_nat(&self, nat: &NatGateway) -> Result<DeleteStep, VpcError> {
        self.store.delete_nat_gateway(&nat.id).await?;
        if !self.wait_for_nat(&nat.id, "deleted").await? {
            return Err(VpcError::conflict(
                "DEPENDENCY_VIOLATION",
                format!("NAT gateway {} is still being deleted. Try again.", nat.id),
            ));
        }
        let mut out = step("NAT gateway", [nat.id.clone()]);
        for address in &nat.allocation_ids {
            self.store.release_address(address).await?;
            out.deleted.push(Deleted {
                kind: "Elastic IP",
                id: address.clone(),
            });
        }
        Ok(out)
    }

    /// Groups that reference each other can't be deleted, so every reference goes first.
    async fn delete_groups(&self, groups: &[SecurityGroup]) -> Result<DeleteStep, VpcError> {
        let custom: Vec<&SecurityGroup> = groups.iter().filter(|g| !g.is_default).collect();
        for group in groups {
            for rule in &group.rules {
                if custom.iter().any(|c| c.id == rule.peer) {
                    self.store
                        .delete_rule(&group.id, &rule.id, rule.direction == Direction::Inbound)
                        .await?;
                }
            }
        }
        for group in &custom {
            self.store.delete_group(&group.id).await?;
        }
        Ok(step("Security group", custom.iter().map(|g| g.id.clone())))
    }
}
