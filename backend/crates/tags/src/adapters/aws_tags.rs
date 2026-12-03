use std::collections::{BTreeSet, HashMap};

use async_trait::async_trait;
use futures::future::try_join_all;
use shared::aws::{AwsClients, Clients, aws_failure};

use crate::{
    domain::{
        Extra, Found, TaggedResource, Tags, Wiring, cost::CostFact, design::DesignFact, rules,
    },
    error::TagsError,
    ports::out::TagStore,
};

type R<T> = Result<T, TagsError>;

/// [`TagStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsTagStore {
    aws: AwsClients,
}

impl AwsTagStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    pub(super) async fn clients(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

/// Key and value pairs of any SDK, as a sorted map.
fn to_tags<'a>(pairs: impl IntoIterator<Item = (Option<&'a str>, Option<&'a str>)>) -> Tags {
    pairs
        .into_iter()
        .map(|(k, v)| (owned(k), owned(v)))
        .collect()
}

#[async_trait]
impl TagStore for AwsTagStore {
    async fn tagged(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let found = all!(c.tagging.get_resources().resources_per_page(100));
        Ok(found
            .iter()
            .map(|m| Found {
                arn: owned(m.resource_arn()),
                tags: to_tags(m.tags().iter().map(|t| (Some(t.key()), Some(t.value())))),
                vpc_id: None,
            })
            .collect())
    }

    async fn databases(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let (instances, clusters) = tokio::try_join!(
            async { Ok::<_, TagsError>(all!(c.rds.describe_db_instances())) },
            async { Ok::<_, TagsError>(all!(c.rds.describe_db_clusters())) },
        )?;
        let instances = instances.iter().map(|i| Found {
            arn: owned(i.db_instance_arn()),
            tags: to_tags(i.tag_list().iter().map(|t| (t.key(), t.value()))),
            vpc_id: i
                .db_subnet_group()
                .and_then(|g| g.vpc_id())
                .filter(|v| !v.is_empty())
                .map(str::to_owned),
        });
        let clusters = clusters.iter().map(|c| Found {
            arn: owned(c.db_cluster_arn()),
            tags: to_tags(c.tag_list().iter().map(|t| (t.key(), t.value()))),
            vpc_id: None,
        });
        Ok(instances.chain(clusters).collect())
    }

    async fn caches(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let client = &c.elasticache;
        let (groups, clusters, serverless) = tokio::try_join!(
            async { Ok::<_, TagsError>(all!(client.describe_replication_groups())) },
            async { Ok::<_, TagsError>(all!(client.describe_cache_clusters())) },
            async { Ok::<_, TagsError>(all!(client.describe_serverless_caches())) },
        )?;
        // A group's nodes are clusters too: only those outside a group are caches of their own.
        let arns: Vec<String> = groups
            .iter()
            .filter_map(|g| g.arn())
            .chain(
                clusters
                    .iter()
                    .filter(|c| c.replication_group_id().is_none())
                    .filter_map(|c| c.arn()),
            )
            .chain(serverless.iter().filter_map(|s| s.arn()))
            .filter(|a| !a.is_empty())
            .map(str::to_owned)
            .collect();
        try_join_all(arns.into_iter().map(|arn| async move {
            // AWS refuses to list them while the cache changes.
            let tags = client
                .list_tags_for_resource()
                .resource_name(&arn)
                .send()
                .await
                .map(|o| to_tags(o.tag_list().iter().map(|t| (t.key(), t.value()))))
                .unwrap_or_default();
            Ok::<_, TagsError>(Found {
                arn,
                tags,
                vpc_id: None,
            })
        }))
        .await
    }

    async fn roles(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let iam = &c.iam;
        let roles = all!(iam.list_roles());
        try_join_all(roles.iter().map(|r| async move {
            let tags = all!(iam.list_role_tags().role_name(r.role_name()));
            Ok::<_, TagsError>(Found {
                arn: r.arn().to_owned(),
                tags: to_tags(tags.iter().map(|t| (Some(t.key()), Some(t.value())))),
                vpc_id: None,
            })
        }))
        .await
    }

    async fn extras(&self, kinds: &BTreeSet<String>) -> R<HashMap<String, Extra>> {
        let c = self.clients().await?;
        let has = |k: &str| kinds.contains(k);
        let mut out: HashMap<String, Extra> = HashMap::new();
        let mut put = |id: Option<&str>, vpc: Option<&str>, name: Option<&str>| {
            let text = |v: Option<&str>| v.filter(|v| !v.is_empty()).map(str::to_owned);
            if let Some(id) = text(id) {
                out.insert(
                    id,
                    Extra {
                        vpc_id: text(vpc),
                        name: text(name),
                    },
                );
            }
        };
        if has("ec2:subnet") {
            for s in all!(c.ec2.describe_subnets()) {
                put(s.subnet_id(), s.vpc_id(), None);
            }
        }
        if has("ec2:security-group") {
            for g in all!(c.ec2.describe_security_groups()) {
                put(g.group_id(), g.vpc_id(), g.group_name());
            }
        }
        if has("ec2:route-table") {
            for t in all!(c.ec2.describe_route_tables()) {
                put(t.route_table_id(), t.vpc_id(), None);
            }
        }
        if has("ec2:internet-gateway") {
            for g in all!(c.ec2.describe_internet_gateways()) {
                let vpc = g.attachments().first().and_then(|a| a.vpc_id());
                put(g.internet_gateway_id(), vpc, None);
            }
        }
        if has("ec2:instance") {
            for r in all!(c.ec2.describe_instances()) {
                for i in r.instances() {
                    put(i.instance_id(), i.vpc_id(), None);
                }
            }
        }
        if has("elasticloadbalancing:loadbalancer") {
            for l in all!(c.elb.describe_load_balancers()) {
                let id = rules::parse_arn(l.load_balancer_arn().unwrap_or_default()).id;
                put(Some(&id), l.vpc_id(), None);
            }
        }
        if has("elasticloadbalancing:targetgroup") {
            for t in all!(c.elb.describe_target_groups()) {
                let id = rules::parse_arn(t.target_group_arn().unwrap_or_default()).id;
                put(Some(&id), t.vpc_id(), None);
            }
        }
        Ok(out)
    }

    async fn wiring(&self, resources: &[TaggedResource]) -> R<Wiring> {
        self.read_wiring(resources).await
    }

    async fn cost_facts(&self, resources: &[TaggedResource]) -> R<HashMap<String, CostFact>> {
        self.read_cost_facts(resources).await
    }

    async fn design_facts(&self, resources: &[TaggedResource]) -> R<HashMap<String, DesignFact>> {
        self.read_design_facts(resources).await
    }
}
