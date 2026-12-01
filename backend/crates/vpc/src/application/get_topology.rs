use super::{VpcUseCases, check_id};
use crate::{
    domain::{BlockerKind, Cache, CacheKind, CacheRef, Subnet, Topology, rules},
    error::VpcError,
};

impl VpcUseCases {
    /// Everything in the VPC. Deleted NAT gateways and terminated instances are left out.
    #[tracing::instrument(skip(self))]
    pub async fn get_topology(&self, id: &str) -> Result<Topology, VpcError> {
        check_id("id", "vpc", id)?;
        let vpc = self.store.vpc(id).await?;
        let (
            raw_subnets,
            mut route_tables,
            mut internet_gateways,
            mut nat_gateways,
            mut endpoints,
            mut security_groups,
            mut network_acls,
            mut instances,
            mut blockers,
            load_balancers,
            users,
            caches,
        ) = tokio::try_join!(
            self.store.subnets(Some(id)),
            self.store.route_tables(id),
            self.store.internet_gateways(id),
            self.store.nat_gateways(id),
            self.store.endpoints(id),
            self.store.security_groups(id),
            self.store.network_acls(id),
            self.store.instances(id),
            self.store.blockers(id),
            self.store.load_balancers(id),
            self.store.network_users(),
            self.store.caches(),
        )?;

        let main = route_tables.iter().find(|t| t.main);
        let mut subnets: Vec<Subnet> = raw_subnets
            .into_iter()
            .map(|s| {
                let explicit = route_tables.iter().find(|t| t.subnet_ids.contains(&s.id));
                let table = explicit.or(main);
                Subnet {
                    kind: rules::subnet_kind(table),
                    route_table_id: table.map(|t| t.id.clone()),
                    explicit_route_table: explicit.is_some(),
                    id: s.id,
                    name: s.name,
                    cidr: s.cidr,
                    availability_zone: s.availability_zone,
                    available_ips: s.available_ips,
                    auto_assign_public_ip: s.auto_assign_public_ip,
                }
            })
            .collect();

        subnets.sort_by(|a, b| a.id.cmp(&b.id));
        route_tables.sort_by(|a, b| a.id.cmp(&b.id));
        internet_gateways.sort_by(|a, b| a.id.cmp(&b.id));
        nat_gateways.sort_by(|a, b| a.id.cmp(&b.id));
        endpoints.sort_by(|a, b| a.id.cmp(&b.id));
        security_groups.sort_by(|a, b| a.id.cmp(&b.id));
        for group in &mut security_groups {
            group.rules.sort_by(|a, b| a.id.cmp(&b.id));
        }
        network_acls.sort_by(|a, b| a.id.cmp(&b.id));
        instances.sort_by(|a, b| a.id.cmp(&b.id));
        for b in &mut blockers {
            b.load_balancer_arn = rules::balancer_of(&b.description, &load_balancers);
            if b.load_balancer_arn.is_some() {
                b.kind = BlockerKind::LoadBalancer;
            } else if let Some(cache) = rules::cache_of(&b.description, &caches) {
                b.kind = BlockerKind::Cache;
                b.cache = Some(CacheRef {
                    id: cache.id.clone(),
                    kind: cache.kind,
                });
            }
        }
        let here: Vec<_> = users.iter().filter(|u| u.vpc_id == id).collect();
        blockers.extend(here.iter().map(|u| u.as_blocker()));
        let mut databases: Vec<_> = here.iter().filter_map(|u| u.database.clone()).collect();
        databases.sort_by(|a, b| a.id.cmp(&b.id));
        blockers.sort_by(|a, b| a.id.cmp(&b.id));
        let is_here = |c: &Cache| match c.kind {
            CacheKind::Serverless => c
                .subnet_ids
                .iter()
                .any(|x| subnets.iter().any(|s| &s.id == x)),
            _ => c.vpc_id == id,
        };
        let mut caches: Vec<_> = caches.into_iter().filter(is_here).collect();
        caches.sort_by(|a, b| (&a.id, a.kind).cmp(&(&b.id, b.kind)));
        for cache in &mut caches {
            cache.subnet_ids.sort();
        }
        Ok(Topology {
            vpc,
            subnets,
            route_tables,
            internet_gateways,
            nat_gateways,
            endpoints,
            security_groups,
            network_acls,
            instances,
            load_balancers,
            databases,
            caches,
            blockers,
        })
    }
}
