use super::VpcUseCases;
use crate::{
    domain::{NewSubnet, cidr::Cidr, rules},
    error::VpcError,
};

const TIERS: [&str; 3] = ["public", "private", "isolated"];

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_vpc(
        &self,
        name: &str,
        cidr: &str,
        three_tier: bool,
    ) -> Result<String, VpcError> {
        let cidr = rules::sized_cidr(cidr, 16, 28).map_err(|m| VpcError::field("cidr", m))?;
        if three_tier && cidr.prefix > 24 {
            return Err(VpcError::field(
                "cidr",
                "The 3-tier template needs /24 or larger, to fit six subnets",
            ));
        }
        let id = self.store.create_vpc(name, &cidr.to_string()).await?;
        if three_tier {
            self.build_three_tier(&id, name, cidr).await?;
        }
        Ok(id)
    }

    /// 2 zones × public, private and isolated subnets, an internet gateway, one NAT gateway and
    /// a route table per tier.
    async fn build_three_tier(&self, vpc: &str, name: &str, cidr: Cidr) -> Result<(), VpcError> {
        let label = |suffix: &str| {
            if name.is_empty() {
                suffix.to_owned()
            } else {
                format!("{name}-{suffix}")
            }
        };
        let zones = self.list_zones().await?;
        let mut blocks = cidr.split(4, 6).into_iter();

        self.store.enable_dns_hostnames(vpc).await?;
        let gateway = self.create_internet_gateway(vpc, &label("igw")).await?;
        let mut subnets: Vec<(&str, Vec<String>)> = Vec::new();
        for tier in TIERS {
            let mut ids = Vec::new();
            for zone in zones.iter().take(2) {
                let Some(block) = blocks.next() else { break };
                let letter = zone.name.chars().last().unwrap_or('a');
                let subnet = NewSubnet {
                    name: label(&format!("{tier}-{letter}")),
                    cidr: block.to_string(),
                    availability_zone: Some(zone.name.clone()),
                    auto_assign_public_ip: tier == "public",
                };
                ids.push(self.store.create_subnet(vpc, &subnet).await?);
            }
            subnets.push((tier, ids));
        }
        let first_public = subnets[0].1.first().ok_or(VpcError::NotFound)?;
        let nat = self
            .store
            .create_nat_gateway(first_public, &label("nat"))
            .await?;
        self.wait_for_nat(&nat, "available").await?;

        for (tier, ids) in &subnets {
            let table = self.store.create_route_table(vpc, &label(tier)).await?;
            for subnet in ids {
                self.store.associate(&table, subnet).await?;
            }
            let target = match *tier {
                "public" => Some(&gateway),
                "private" => Some(&nat),
                _ => None,
            };
            if let Some(target) = target {
                self.store.create_route(&table, "0.0.0.0/0", target).await?;
            }
        }
        Ok(())
    }
}
