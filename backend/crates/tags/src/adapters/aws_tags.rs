use std::collections::{BTreeSet, HashMap, HashSet};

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

/// Every CloudFront distribution.
pub(super) async fn distributions(
    c: &Clients,
) -> R<Vec<aws_sdk_cloudfront::types::DistributionSummary>> {
    let pages = c
        .cloudfront
        .list_distributions()
        .into_paginator()
        .send()
        .collect::<Result<Vec<_>, _>>()
        .await
        .map_err(aws_failure)?;
    Ok(pages
        .iter()
        .filter_map(|p| p.distribution_list())
        .flat_map(|l| l.items().iter().cloned())
        .collect())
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

    async fn groups(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let groups = all!(c.autoscaling.describe_auto_scaling_groups());
        Ok(groups
            .iter()
            .map(|g| Found {
                arn: owned(g.auto_scaling_group_arn()),
                tags: to_tags(g.tags().iter().map(|t| (t.key(), t.value()))),
                vpc_id: None,
            })
            .collect())
    }

    async fn distributions(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let client = &c.cloudfront;
        let all = distributions(&c).await?;
        try_join_all(all.iter().map(|d| async move {
            let out = client
                .list_tags_for_resource()
                .resource(d.arn())
                .send()
                .await
                .map_err(aws_failure)?;
            let items = out.tags().map(|t| t.items()).unwrap_or_default();
            Ok::<_, TagsError>(Found {
                arn: d.arn().to_owned(),
                tags: to_tags(items.iter().map(|t| (Some(t.key()), t.value()))),
                vpc_id: None,
            })
        }))
        .await
    }

    async fn zones(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let zones = all!(c.route53.list_hosted_zones());
        let ids: Vec<String> = zones
            .iter()
            .map(|z| z.id().replacen("/hostedzone/", "", 1))
            .collect();
        let mut tags: HashMap<String, Tags> = HashMap::new();
        // At most 10 a call.
        for chunk in ids.chunks(10) {
            let out = c
                .route53
                .list_tags_for_resources()
                .resource_type(aws_sdk_route53::types::TagResourceType::Hostedzone)
                .set_resource_ids(Some(chunk.to_vec()))
                .send()
                .await
                .map_err(aws_failure)?;
            for set in out.resource_tag_sets() {
                let pairs = set.tags().iter().map(|t| (t.key(), t.value()));
                tags.insert(owned(set.resource_id()), to_tags(pairs));
            }
        }
        Ok(ids
            .into_iter()
            .map(|id| Found {
                arn: format!("arn:aws:route53:::hostedzone/{id}"),
                tags: tags.remove(&id).unwrap_or_default(),
                vpc_id: None,
            })
            .collect())
    }

    async fn apis(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let region = &self.aws.settings().emulator_region;
        let mut found = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = c
                .apigateway
                .get_apis()
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            found.extend(out.items().iter().map(|a| {
                Found {
                    arn: format!("arn:aws:apigateway:{region}::/apis/{}", owned(a.api_id())),
                    tags: a
                        .tags()
                        .map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
                        .unwrap_or_default(),
                    vpc_id: None,
                }
            }));
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() {
                break;
            }
        }
        // REST APIs carry their tags too; the tagging API finds neither kind.
        let mut position: Option<String> = None;
        loop {
            let out = c
                .restapi
                .get_rest_apis()
                .set_position(position)
                .limit(500)
                .send()
                .await
                .map_err(aws_failure)?;
            found.extend(out.items().iter().map(|a| {
                Found {
                    arn: format!("arn:aws:apigateway:{region}::/restapis/{}", owned(a.id())),
                    tags: a
                        .tags()
                        .map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
                        .unwrap_or_default(),
                    vpc_id: None,
                }
            }));
            position = out.position().filter(|t| !t.is_empty()).map(str::to_owned);
            if position.is_none() {
                return Ok(found);
            }
        }
    }

    async fn cognito_pools(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let region = &self.aws.settings().emulator_region;
        let mut pools = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = c
                .cognito
                .list_user_pools()
                .max_results(60)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            pools.extend(out.user_pools().iter().map(|p| owned(p.id())));
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() {
                break;
            }
        }
        let mut ids = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = c
                .identity
                .list_identity_pools()
                .max_results(60)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            ids.extend(
                out.identity_pools()
                    .iter()
                    .map(|p| owned(p.identity_pool_id())),
            );
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() {
                break;
            }
        }
        let account = if ids.is_empty() {
            String::new()
        } else {
            let me = c
                .sts
                .get_caller_identity()
                .send()
                .await
                .map_err(aws_failure)?;
            owned(me.account())
        };
        let (c, account) = (&c, &account);
        let (user_pools, identity_pools) = tokio::try_join!(
            try_join_all(pools.iter().map(|id| async move {
                let out = c
                    .cognito
                    .describe_user_pool()
                    .user_pool_id(id)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                let p = out.user_pool();
                Ok::<_, TagsError>(Found {
                    arn: owned(p.and_then(|p| p.arn())),
                    tags: p
                        .and_then(|p| p.user_pool_tags())
                        .map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
                        .unwrap_or_default(),
                    vpc_id: None,
                })
            })),
            try_join_all(ids.iter().map(|id| async move {
                let p = c
                    .identity
                    .describe_identity_pool()
                    .identity_pool_id(id)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, TagsError>(Found {
                    arn: format!(
                        "arn:aws:cognito-identity:{region}:{account}:identitypool/{}",
                        p.identity_pool_id()
                    ),
                    tags: p
                        .identity_pool_tags()
                        .map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
                        .unwrap_or_default(),
                    vpc_id: None,
                })
            })),
        )?;
        Ok(user_pools.into_iter().chain(identity_pools).collect())
    }

    async fn trails(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let out = c
            .cloudtrail
            .describe_trails()
            .include_shadow_trails(false)
            .send()
            .await
            .map_err(aws_failure)?;
        let arns: Vec<String> = out
            .trail_list()
            .iter()
            .filter_map(|t| t.trail_arn())
            .filter(|a| !a.is_empty())
            .map(str::to_owned)
            .collect();
        let mut found = Vec::new();
        for chunk in arns.chunks(20) {
            let out = c
                .cloudtrail
                .list_tags()
                .set_resource_id_list(Some(chunk.to_vec()))
                .send()
                .await
                .map_err(aws_failure)?;
            found.extend(out.resource_tag_list().iter().map(|r| Found {
                arn: owned(r.resource_id()),
                tags: to_tags(r.tags_list().iter().map(|t| (Some(t.key()), t.value()))),
                vpc_id: None,
            }));
        }
        Ok(found)
    }

    async fn file_systems(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let all = all!(c.efs.describe_file_systems());
        Ok(all
            .iter()
            .map(|f| Found {
                arn: owned(f.file_system_arn()),
                tags: to_tags(f.tags().iter().map(|t| (Some(t.key()), Some(t.value())))),
                vpc_id: None,
            })
            .collect())
    }

    async fn streams(&self) -> R<Vec<Found>> {
        let c = self.clients().await?;
        let client = &c.kinesis;
        let mut streams = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = client
                .list_streams()
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            streams.extend(out.stream_summaries().iter().cloned());
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() {
                break;
            }
        }
        try_join_all(streams.iter().map(|s| async move {
            // Tags come 50 at a time, after the last key of the page before.
            let mut tags: Vec<aws_sdk_kinesis::types::Tag> = Vec::new();
            loop {
                let out = client
                    .list_tags_for_stream()
                    .stream_name(s.stream_name())
                    .set_exclusive_start_tag_key(tags.last().map(|t| t.key().to_owned()))
                    .send()
                    .await
                    .map_err(aws_failure)?;
                let page = out.tags();
                tags.extend(page.iter().cloned());
                if !out.has_more_tags() || page.is_empty() {
                    break;
                }
            }
            Ok::<_, TagsError>(Found {
                arn: s.stream_arn().to_owned(),
                tags: to_tags(tags.iter().map(|t| (Some(t.key()), t.value()))),
                vpc_id: None,
            })
        }))
        .await
    }

    async fn gone_nat_gateways(&self) -> R<HashSet<String>> {
        let c = self.clients().await?;
        let all = all!(c.ec2.describe_nat_gateways());
        Ok(all
            .iter()
            .filter(|g| matches!(g.state().map(|s| s.as_str()), Some("deleted" | "deleting")))
            .filter_map(|g| g.nat_gateway_id().map(str::to_owned))
            .collect())
    }

    async fn gone_keys(&self, arns: &[String]) -> R<HashSet<String>> {
        let c = self.clients().await?;
        let states = try_join_all(arns.iter().map(|arn| {
            let kms = &c.kms;
            async move {
                // A key that can't be read for another reason stays: one failing call mustn't
                // empty the list. A key KMS no longer knows is gone.
                let state = match kms.describe_key().key_id(arn).send().await {
                    Ok(out) => out
                        .key_metadata()
                        .and_then(|m| m.key_state())
                        .map(|s| s.as_str().to_owned()),
                    Err(e) => match aws_failure(e).code.as_deref() {
                        Some("NotFoundException") => Some("PendingDeletion".to_owned()),
                        _ => None,
                    },
                };
                Ok::<_, TagsError>((arn, state))
            }
        }))
        .await?;
        Ok(states
            .into_iter()
            .filter(|(_, state)| state.as_deref().is_some_and(rules::key_is_gone))
            .map(|(arn, _)| arn.clone())
            .collect())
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
        // A file system is in the VPC of its mount targets.
        if has("elasticfilesystem:file-system") {
            let systems = all!(c.efs.describe_file_systems());
            let ids: Vec<&str> = systems.iter().map(|f| f.file_system_id()).collect();
            let vpcs = try_join_all(ids.iter().map(|id| {
                let efs = &c.efs;
                async move {
                    let targets = all!(efs.describe_mount_targets().file_system_id(*id));
                    let vpc = targets.first().and_then(|t| t.vpc_id()).map(str::to_owned);
                    Ok::<_, TagsError>((*id, vpc))
                }
            }))
            .await?;
            for (id, vpc) in vpcs {
                put(Some(id), vpc.as_deref(), None);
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
