//! What the services say about where tagged resources sit and how they link. Only the kinds
//! present are read.

use std::collections::{BTreeSet, HashMap, HashSet};

use aws_sdk_elasticloadbalancingv2::types::Action;
use futures::future::try_join_all;
use shared::aws::{Clients, aws_failure};

use super::{AwsTagStore, aws_tags::distributions};
use crate::{
    domain::{
        DiagramLink, GroupRule, Place, SubnetFact, TaggedResource, Wiring,
        diagram::{
            alias_label, bucket_of_domain, bus_and_rule, function_of_uri, listener_label,
            permission_label, plain_dns,
        },
        rules,
    },
    error::TagsError,
};

type R<T> = Result<T, TagsError>;
/// Places and links one service adds.
type Piece = (Vec<Place>, Vec<DiagramLink>);

fn owned<'a>(list: impl IntoIterator<Item = Option<&'a str>>) -> Vec<String> {
    list.into_iter().flatten().map(str::to_owned).collect()
}

fn place(arn: &str, subnet_ids: Vec<String>, group_ids: Vec<String>) -> Place {
    Place {
        arn: arn.to_owned(),
        subnet_ids,
        group_ids,
    }
}

fn link(from: &str, to: &str, kind: &str, label: String) -> DiagramLink {
    DiagramLink {
        from: from.to_owned(),
        to: to.to_owned(),
        kind: kind.to_owned(),
        label,
    }
}

/// An instance is known by its ID only.
fn instance_arn(id: &str) -> String {
    format!("arn:aws:ec2:::instance/{id}")
}

/// An Auto Scaling group is known by its name.
fn group_arn(name: &str) -> String {
    format!("arn:aws:autoscaling:::autoScalingGroup::autoScalingGroupName/{name}")
}

fn distribution_arn(id: &str) -> String {
    format!("arn:aws:cloudfront:::distribution/{id}")
}

/// The launch template data an Auto Scaling group launches its instances with.
pub(super) async fn launch_template_of(
    c: &Clients,
    g: &aws_sdk_autoscaling::types::AutoScalingGroup,
) -> R<Option<aws_sdk_ec2::types::ResponseLaunchTemplateData>> {
    let spec = g.launch_template().or_else(|| {
        g.mixed_instances_policy()
            .and_then(|m| m.launch_template())
            .and_then(|l| l.launch_template_specification())
    });
    let Some(spec) = spec else { return Ok(None) };
    let Some(id) = spec.launch_template_id().filter(|id| !id.is_empty()) else {
        return Ok(None);
    };
    let out = c
        .ec2
        .describe_launch_template_versions()
        .launch_template_id(id)
        .versions(spec.version().unwrap_or("$Default"))
        .send()
        .await
        .map_err(aws_failure)?;
    Ok(out
        .launch_template_versions()
        .first()
        .and_then(|v| v.launch_template_data())
        .cloned())
}

/// Every record of a hosted zone, page by page (Route 53 pages by the next record's name, type
/// and set).
pub(super) async fn records_of(
    c: &Clients,
    zone_id: &str,
) -> R<Vec<aws_sdk_route53::types::ResourceRecordSet>> {
    let mut all = Vec::new();
    let mut next: (
        Option<String>,
        Option<aws_sdk_route53::types::RrType>,
        Option<String>,
    ) = (None, None, None);
    loop {
        let out = c
            .route53
            .list_resource_record_sets()
            .hosted_zone_id(zone_id)
            .set_start_record_name(next.0)
            .set_start_record_type(next.1)
            .set_start_record_identifier(next.2)
            .send()
            .await
            .map_err(aws_failure)?;
        all.extend(out.resource_record_sets().iter().cloned());
        if !out.is_truncated() {
            return Ok(all);
        }
        next = (
            out.next_record_name().map(str::to_owned),
            out.next_record_type().cloned(),
            out.next_record_identifier().map(str::to_owned),
        );
    }
}

/// The target groups an action forwards to.
pub(super) fn forwards_to(actions: &[Action]) -> Vec<String> {
    actions
        .iter()
        .filter(|a| a.r#type().map(|t| t.as_str()) == Some("forward"))
        .flat_map(|a| {
            let config = a
                .forward_config()
                .map(|c| c.target_groups())
                .unwrap_or_default();
            std::iter::once(a.target_group_arn())
                .chain(config.iter().map(|t| t.target_group_arn()))
                .flatten()
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .collect()
}

/// The tagged resources of one kind.
struct Nodes<'a> {
    all: &'a [TaggedResource],
    keys: HashSet<(String, String, String)>,
}

impl<'a> Nodes<'a> {
    fn new(all: &'a [TaggedResource]) -> Self {
        let keys = all
            .iter()
            .map(|r| (r.service.clone(), r.kind.clone(), r.id.clone()))
            .collect();
        Self { all, keys }
    }

    fn of(&self, service: &str, kind: &str) -> Vec<&'a TaggedResource> {
        self.all
            .iter()
            .filter(|r| r.service == service && r.kind == kind)
            .collect()
    }

    fn has(&self, service: &str, kinds: &[&str]) -> bool {
        kinds.iter().any(|k| !self.of(service, k).is_empty())
    }

    fn holds(&self, arn: &str) -> bool {
        let p = rules::parse_arn(arn);
        self.keys.contains(&(p.service, p.kind, p.id))
    }
}

async fn subnets(c: &Clients) -> R<HashMap<String, SubnetFact>> {
    let (all, tables) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(c.ec2.describe_subnets())) },
        async { Ok::<_, TagsError>(all!(c.ec2.describe_route_tables())) },
    )?;
    let to_internet = |t: &aws_sdk_ec2::types::RouteTable| {
        t.routes()
            .iter()
            .any(|r| r.gateway_id().is_some_and(|g| g.starts_with("igw-")))
    };
    let mut out = HashMap::new();
    for s in &all {
        let Some(id) = s.subnet_id() else { continue };
        // A subnet without a table of its own uses its VPC's main table.
        let table = tables
            .iter()
            .find(|t| t.associations().iter().any(|a| a.subnet_id() == Some(id)))
            .or_else(|| {
                tables.iter().find(|t| {
                    t.vpc_id() == s.vpc_id()
                        && t.associations().iter().any(|a| a.main() == Some(true))
                })
            });
        out.insert(
            id.to_owned(),
            SubnetFact {
                zone: s.availability_zone().map(str::to_owned),
                public: table.is_some_and(to_internet),
            },
        );
    }
    Ok(out)
}

async fn instances(c: &Clients) -> R<Piece> {
    let mut places = Vec::new();
    for r in all!(c.ec2.describe_instances()) {
        for i in r.instances() {
            let Some(id) = i.instance_id() else { continue };
            let groups = owned(i.security_groups().iter().map(|g| g.group_id()));
            places.push(place(&instance_arn(id), owned([i.subnet_id()]), groups));
        }
    }
    Ok((places, vec![]))
}

async fn load_balancers(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let all = all!(c.elb.describe_load_balancers());
    let tagged: Vec<_> = all
        .iter()
        .filter(|lb| nodes.holds(lb.load_balancer_arn().unwrap_or_default()))
        .collect();
    let pieces = try_join_all(tagged.into_iter().map(|lb| async move {
        let arn = lb.load_balancer_arn().unwrap_or_default();
        let subnets = owned(lb.availability_zones().iter().map(|z| z.subnet_id()));
        let groups = owned(lb.security_groups().iter().map(|g| Some(g.as_str())));
        let listeners = all!(c.elb.describe_listeners().load_balancer_arn(arn));
        let links = try_join_all(listeners.iter().map(|l| async move {
            let listener = l.listener_arn().unwrap_or_default();
            let rules = all!(c.elb.describe_rules().listener_arn(listener));
            let protocol = l.protocol().map(|p| p.as_str()).unwrap_or_default();
            let label = listener_label(protocol, l.port());
            let groups = forwards_to(l.default_actions())
                .into_iter()
                .chain(rules.iter().flat_map(|r| forwards_to(r.actions())));
            Ok::<_, TagsError>(
                groups
                    .map(|tg| link(arn, &tg, "listener", label.clone()))
                    .collect::<Vec<_>>(),
            )
        }))
        .await?;
        Ok::<_, TagsError>((place(arn, subnets, groups), links.concat()))
    }))
    .await?;
    let (places, links): (Vec<_>, Vec<_>) = pieces.into_iter().unzip();
    Ok((places, links.concat()))
}

async fn target_groups(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let links = try_join_all(
        nodes
            .of("elasticloadbalancing", "targetgroup")
            .into_iter()
            .map(|tg| async move {
                let out = c
                    .elb
                    .describe_target_health()
                    .target_group_arn(&tg.arn)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, TagsError>(
                    out.target_health_descriptions()
                        .iter()
                        .filter_map(|t| t.target())
                        .map(|t| {
                            let id = t.id().unwrap_or_default();
                            let to = if id.starts_with("arn:") {
                                id.to_owned()
                            } else {
                                instance_arn(id)
                            };
                            let label = t.port().filter(|p| *p != 0).map(|p| format!("port {p}"));
                            link(&tg.arn, &to, "target", label.unwrap_or_default())
                        })
                        .collect::<Vec<_>>(),
                )
            }),
    )
    .await?;
    Ok((vec![], links.concat()))
}

async fn databases(c: &Clients) -> R<Piece> {
    let (instances, clusters, groups) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(c.rds.describe_db_instances())) },
        async { Ok::<_, TagsError>(all!(c.rds.describe_db_clusters())) },
        async { Ok::<_, TagsError>(all!(c.rds.describe_db_subnet_groups())) },
    )?;
    let subnets_of = |name: Option<&str>| {
        let group = groups
            .iter()
            .find(|g| name.is_some() && g.db_subnet_group_name() == name);
        owned(
            group
                .map(|g| g.subnets())
                .unwrap_or_default()
                .iter()
                .map(|s| s.subnet_identifier()),
        )
    };
    let mut places = Vec::new();
    for i in &instances {
        let groups = owned(
            i.vpc_security_groups()
                .iter()
                .map(|g| g.vpc_security_group_id()),
        );
        let name = i.db_subnet_group().and_then(|g| g.db_subnet_group_name());
        places.push(place(
            i.db_instance_arn().unwrap_or_default(),
            subnets_of(name),
            groups,
        ));
    }
    for cl in &clusters {
        let groups = owned(
            cl.vpc_security_groups()
                .iter()
                .map(|g| g.vpc_security_group_id()),
        );
        places.push(place(
            cl.db_cluster_arn().unwrap_or_default(),
            subnets_of(cl.db_subnet_group()),
            groups,
        ));
    }
    Ok((places, vec![]))
}

async fn caches(c: &Clients) -> R<Piece> {
    let client = &c.elasticache;
    let (groups, clusters, serverless, subnet_groups) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(client.describe_replication_groups())) },
        async { Ok::<_, TagsError>(all!(client.describe_cache_clusters())) },
        async { Ok::<_, TagsError>(all!(client.describe_serverless_caches())) },
        async { Ok::<_, TagsError>(all!(client.describe_cache_subnet_groups())) },
    )?;
    let subnets_of = |name: Option<&str>| {
        let group = subnet_groups
            .iter()
            .find(|g| name.is_some() && g.cache_subnet_group_name() == name);
        owned(
            group
                .map(|g| g.subnets())
                .unwrap_or_default()
                .iter()
                .map(|s| s.subnet_identifier()),
        )
    };
    let network = |list: Vec<&aws_sdk_elasticache::types::CacheCluster>| {
        let subnets = list
            .iter()
            .flat_map(|c| subnets_of(c.cache_subnet_group_name()))
            .collect();
        let groups = list
            .iter()
            .flat_map(|c| owned(c.security_groups().iter().map(|g| g.security_group_id())))
            .collect();
        (subnets, groups)
    };
    let mut places = Vec::new();
    for g in &groups {
        let members = clusters
            .iter()
            .filter(|c| {
                c.replication_group_id().is_some()
                    && c.replication_group_id() == g.replication_group_id()
            })
            .collect();
        let (subnets, sgs) = network(members);
        places.push(place(g.arn().unwrap_or_default(), subnets, sgs));
    }
    for cl in clusters
        .iter()
        .filter(|c| c.replication_group_id().is_none())
    {
        let (subnets, sgs) = network(vec![cl]);
        places.push(place(cl.arn().unwrap_or_default(), subnets, sgs));
    }
    for s in &serverless {
        let subnets = s.subnet_ids().to_vec();
        let sgs = s.security_group_ids().to_vec();
        places.push(place(s.arn().unwrap_or_default(), subnets, sgs));
    }
    Ok((places, vec![]))
}

async fn functions(c: &Clients) -> R<Piece> {
    let (all, mappings) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(c.lambda.list_functions())) },
        async { Ok::<_, TagsError>(all!(c.lambda.list_event_source_mappings())) },
    )?;
    let places = all
        .iter()
        .filter_map(|f| {
            let vpc = f.vpc_config().filter(|v| !v.subnet_ids().is_empty())?;
            let arn = f.function_arn().unwrap_or_default();
            Some(place(
                arn,
                vpc.subnet_ids().to_vec(),
                vpc.security_group_ids().to_vec(),
            ))
        })
        .collect();
    let links = mappings
        .iter()
        .map(|m| {
            let from = m.event_source_arn().unwrap_or_default();
            link(
                from,
                m.function_arn().unwrap_or_default(),
                "trigger",
                String::new(),
            )
        })
        .collect();
    Ok((places, links))
}

async fn rules_of(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let links = try_join_all(
        nodes
            .of("events", "rule")
            .into_iter()
            .map(|rule| async move {
                let (bus, name) = bus_and_rule(&rule.id);
                let bus_arn = format!("arn:aws:events:::event-bus/{bus}");
                let mut links = vec![link(&bus_arn, &rule.arn, "rule", String::new())];
                let mut token: Option<String> = None;
                loop {
                    let call = c
                        .eventbridge
                        .list_targets_by_rule()
                        .event_bus_name(bus)
                        .rule(name);
                    let out = call
                        .set_next_token(token)
                        .send()
                        .await
                        .map_err(aws_failure)?;
                    links.extend(
                        out.targets()
                            .iter()
                            .map(|t| link(&rule.arn, t.arn(), "target", String::new())),
                    );
                    token = out.next_token().map(str::to_owned);
                    if token.is_none() {
                        break;
                    }
                }
                Ok::<_, TagsError>(links)
            }),
    )
    .await?;
    Ok((vec![], links.concat()))
}

async fn nat_gateways(c: &Clients) -> R<Piece> {
    let places = all!(c.ec2.describe_nat_gateways())
        .iter()
        .filter_map(|g| {
            let arn = format!("arn:aws:ec2:::natgateway/{}", g.nat_gateway_id()?);
            Some(place(&arn, owned([g.subnet_id()]), vec![]))
        })
        .collect();
    Ok((places, vec![]))
}

/// Groups sit in their subnets with their launch template's security groups, link to their
/// instances, and are the targets of their target groups.
async fn auto_scaling_groups(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let all = all!(c.autoscaling.describe_auto_scaling_groups());
    let pieces = try_join_all(
        all.iter()
            .filter_map(|g| {
                let arn = group_arn(g.auto_scaling_group_name()?);
                nodes.holds(&arn).then_some((g, arn))
            })
            .map(|(g, arn)| async move {
                let data = launch_template_of(c, g).await?;
                let groups: Vec<String> = data
                    .iter()
                    .flat_map(|d| {
                        d.security_group_ids().iter().cloned().chain(
                            d.network_interfaces()
                                .iter()
                                .flat_map(|n| n.groups().iter().cloned()),
                        )
                    })
                    .collect();
                let subnets = g
                    .vpc_zone_identifier()
                    .unwrap_or_default()
                    .split(',')
                    .map(|s| s.trim().to_owned())
                    .collect();
                let members = g
                    .instances()
                    .iter()
                    .filter_map(|i| i.instance_id())
                    .map(|id| link(&arn, &instance_arn(id), "member", String::new()));
                let targets = g
                    .target_group_arns()
                    .iter()
                    .map(|tg| link(tg, &arn, "target", String::new()));
                let links = members.chain(targets).collect::<Vec<_>>();
                Ok::<_, TagsError>((place(&arn, subnets, groups), links))
            }),
    )
    .await?;
    let (places, links): (Vec<_>, Vec<_>) = pieces.into_iter().unzip();
    Ok((places, links.concat()))
}

async fn topics(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let links = try_join_all(nodes.of("sns", "topic").into_iter().map(|t| async move {
        let subscriptions = all!(c.sns.list_subscriptions_by_topic().topic_arn(&t.arn));
        Ok::<_, TagsError>(
            subscriptions
                .iter()
                .filter_map(|s| s.endpoint())
                .map(|to| link(&t.arn, to, "subscription", String::new()))
                .collect::<Vec<_>>(),
        )
    }))
    .await?;
    Ok((vec![], links.concat()))
}

/// Distributions and alias records name what they point to by DNS name.
async fn edges(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let (distributions, balancers) = tokio::try_join!(distributions(c), async {
        if nodes.has("elasticloadbalancing", &["loadbalancer"]) {
            Ok::<_, TagsError>(all!(c.elb.describe_load_balancers()))
        } else {
            Ok(Vec::new())
        }
    })?;
    let balancer_named = |name: &str| {
        balancers
            .iter()
            .find(|b| plain_dns(b.dns_name()) == name)
            .and_then(|b| b.load_balancer_arn())
            .map(str::to_owned)
    };
    let mut links = Vec::new();
    if nodes.has("cloudfront", &["distribution"]) {
        for d in &distributions {
            let from = distribution_arn(d.id());
            if !nodes.holds(&from) {
                continue;
            }
            let origins = d.origins().map(|o| o.items()).unwrap_or_default();
            // Labelled with the behaviour that uses the origin: "default", or its path pattern.
            let default = d
                .default_cache_behavior()
                .map(|b| (b.target_origin_id(), "default"));
            let others = d
                .cache_behaviors()
                .map(|b| b.items())
                .unwrap_or_default()
                .iter()
                .map(|b| (b.target_origin_id(), b.path_pattern()));
            for (id, label) in default.into_iter().chain(others) {
                let Some(origin) = origins.iter().find(|o| o.id() == id) else {
                    continue;
                };
                let to = match bucket_of_domain(origin.domain_name()) {
                    Some(bucket) => Some(format!("arn:aws:s3:::{bucket}")),
                    None => balancer_named(&plain_dns(Some(origin.domain_name()))),
                };
                if let Some(to) = to {
                    links.push(link(&from, &to, "origin", label.to_owned()));
                }
            }
        }
    }
    let zones = nodes.of("route53", "hostedzone");
    let records = try_join_all(
        zones
            .iter()
            .map(|zone| async move { Ok::<_, TagsError>((zone, records_of(c, &zone.id).await?)) }),
    )
    .await?;
    for (zone, records) in &records {
        for r in records {
            let name = plain_dns(r.alias_target().map(|a| a.dns_name()));
            if name.is_empty() {
                continue;
            }
            let distribution = distributions
                .iter()
                .find(|d| plain_dns(Some(d.domain_name())) == name);
            let to = match distribution {
                Some(d) => Some(distribution_arn(d.id())),
                None => balancer_named(&name),
            };
            let label = alias_label(r.failover().map(|f| f.as_str()), r.weight());
            if let Some(to) = to {
                links.push(link(&zone.arn, &to, "alias", label));
            }
        }
    }
    Ok((vec![], links))
}

async fn http_apis(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let links = try_join_all(
        nodes
            .of("apigateway", "api")
            .into_iter()
            .map(|api| async move {
                let (integrations, routes) = tokio::try_join!(
                    async {
                        let call = c.apigateway.get_integrations().api_id(&api.id).send();
                        Ok::<_, TagsError>(call.await.map_err(aws_failure)?)
                    },
                    async {
                        let call = c.apigateway.get_routes().api_id(&api.id).send();
                        Ok::<_, TagsError>(call.await.map_err(aws_failure)?)
                    },
                )?;
                // Labelled with the route key ("$default", "ANY /orders").
                let links = routes
                    .items()
                    .iter()
                    .filter_map(|r| {
                        let target = r.target().unwrap_or_default();
                        let id = target.strip_prefix("integrations/").unwrap_or(target);
                        let integration = integrations
                            .items()
                            .iter()
                            .find(|i| i.integration_id() == Some(id))?;
                        let to = function_of_uri(integration.integration_uri())?;
                        Some(link(
                            &api.arn,
                            &to,
                            "integration",
                            r.route_key().unwrap_or_default().to_owned(),
                        ))
                    })
                    .collect::<Vec<_>>();
                Ok::<_, TagsError>(links)
            }),
    )
    .await?;
    Ok((vec![], links.concat()))
}

/// A file system sits in its mount targets' subnets, with their security groups.
async fn file_systems(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let places = try_join_all(
        nodes
            .of("elasticfilesystem", "file-system")
            .into_iter()
            .map(|fs| async move {
                let targets = all!(c.efs.describe_mount_targets().file_system_id(&fs.id));
                let groups = try_join_all(targets.iter().map(|t| async move {
                    let out = c
                        .efs
                        .describe_mount_target_security_groups()
                        .mount_target_id(t.mount_target_id())
                        .send()
                        .await
                        .map_err(aws_failure)?;
                    Ok::<_, TagsError>(out.security_groups().to_vec())
                }))
                .await?;
                let subnets = targets.iter().map(|t| t.subnet_id().to_owned()).collect();
                Ok::<_, TagsError>(place(&fs.arn, subnets, groups.concat()))
            }),
    )
    .await?;
    Ok((places, vec![]))
}

fn text(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

/// What a read finds, or nothing when it fails.
async fn tolerant<T: Default>(read: impl Future<Output = R<T>>) -> R<T> {
    Ok(read.await.unwrap_or_default())
}

/// A tagged key, as an `encryption` link names it.
fn key_arn(id: &str) -> String {
    format!("arn:aws:kms:::key/{id}")
}

/// What the tagged keys encrypt: each data store names its key by ARN, key ID or alias.
async fn encryption(c: &Clients, nodes: &Nodes<'_>) -> R<Piece> {
    let aliases = all!(c.kms.list_aliases());
    let key_of = |value: Option<&str>| -> Option<String> {
        let value = value.filter(|v| !v.is_empty())?;
        let alias = aliases
            .iter()
            .find(|a| a.alias_name() == Some(value) || a.alias_arn() == Some(value));
        let id = match alias {
            Some(a) => a.target_key_id()?.to_owned(),
            None if value.starts_with("arn:") => rules::parse_arn(value).id,
            None => value.to_owned(),
        };
        Some(key_arn(&id))
    };
    let encrypted = |from: Option<&str>, value: Option<&str>| -> Option<DiagramLink> {
        let from = from.filter(|f| !f.is_empty())?;
        Some(link(from, &key_of(value)?, "encryption", String::new()))
    };
    let buckets = try_join_all(nodes.of("s3", "bucket").into_iter().map(|b| async move {
        // No encryption configuration: none to link.
        let Ok(out) = c.s3.get_bucket_encryption().bucket(&b.id).send().await else {
            return Ok::<_, TagsError>(None);
        };
        let key = out
            .server_side_encryption_configuration()
            .map(|config| config.rules())
            .unwrap_or_default()
            .iter()
            .filter_map(|r| r.apply_server_side_encryption_by_default())
            .find(|d| d.sse_algorithm().as_str().starts_with("aws:kms"))
            .and_then(|d| d.kms_master_key_id())
            .map(str::to_owned);
        Ok(Some((b.arn.clone(), key)))
    }));
    // A read that fails links nothing: one store mustn't fail the diagram.
    let queues = try_join_all(nodes.of("sqs", "queue").into_iter().map(|q| async move {
        let read = async {
            let url = c
                .sqs
                .get_queue_url()
                .queue_name(&q.id)
                .send()
                .await
                .map_err(aws_failure)?;
            let out = c
                .sqs
                .get_queue_attributes()
                .set_queue_url(url.queue_url().map(str::to_owned))
                .attribute_names(aws_sdk_sqs::types::QueueAttributeName::KmsMasterKeyId)
                .send()
                .await
                .map_err(aws_failure)?;
            let key = out
                .attributes()
                .and_then(|a| a.get(&aws_sdk_sqs::types::QueueAttributeName::KmsMasterKeyId))
                .cloned();
            Ok::<_, TagsError>((q.arn.clone(), key))
        };
        Ok::<_, TagsError>(read.await.ok())
    }));
    let tables = try_join_all(
        nodes
            .of("dynamodb", "table")
            .into_iter()
            .map(|t| async move {
                let read = async {
                    let out = c
                        .dynamodb
                        .describe_table()
                        .table_name(&t.id)
                        .send()
                        .await
                        .map_err(aws_failure)?;
                    let key = out
                        .table()
                        .and_then(|t| t.sse_description())
                        .and_then(|d| d.kms_master_key_arn())
                        .map(str::to_owned);
                    Ok::<_, TagsError>((t.arn.clone(), key))
                };
                Ok::<_, TagsError>(read.await.ok())
            }),
    );
    let streams = try_join_all(
        nodes
            .of("kinesis", "stream")
            .into_iter()
            .map(|k| async move {
                let read = async {
                    let out = c
                        .kinesis
                        .describe_stream_summary()
                        .stream_name(&k.id)
                        .send()
                        .await
                        .map_err(aws_failure)?;
                    let key = out
                        .stream_description_summary()
                        .filter(|s| s.encryption_type().map(|e| e.as_str()) == Some("KMS"))
                        .and_then(|s| s.key_id())
                        .map(str::to_owned);
                    Ok::<_, TagsError>((k.arn.clone(), key))
                };
                Ok::<_, TagsError>(read.await.ok())
            }),
    );
    let secrets = async {
        if !nodes.has("secretsmanager", &["secret"]) {
            return Ok::<_, TagsError>(vec![]);
        }
        let pages = c
            .secrets
            .list_secrets()
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(pages
            .iter()
            .flat_map(|p| p.secret_list())
            .map(|x| (text(x.arn()), x.kms_key_id().map(str::to_owned)))
            .map(Some)
            .collect())
    };
    let databases = async {
        if !nodes.has("rds", &["db", "cluster"]) {
            return Ok::<_, TagsError>(vec![]);
        }
        let (instances, clusters) = tokio::try_join!(
            async { Ok::<_, TagsError>(all!(c.rds.describe_db_instances())) },
            async { Ok::<_, TagsError>(all!(c.rds.describe_db_clusters())) },
        )?;
        let instances = instances
            .iter()
            .filter(|i| i.storage_encrypted() == Some(true))
            .map(|i| (text(i.db_instance_arn()), i.kms_key_id().map(str::to_owned)));
        let clusters = clusters
            .iter()
            .filter(|cl| cl.storage_encrypted() == Some(true))
            .map(|cl| {
                (
                    text(cl.db_cluster_arn()),
                    cl.kms_key_id().map(str::to_owned),
                )
            });
        Ok(instances.chain(clusters).map(Some).collect())
    };
    let systems = async {
        if !nodes.has("elasticfilesystem", &["file-system"]) {
            return Ok::<_, TagsError>(vec![]);
        }
        let all = all!(c.efs.describe_file_systems());
        Ok(all
            .iter()
            .map(|f| (text(f.file_system_arn()), f.kms_key_id().map(str::to_owned)))
            .map(Some)
            .collect())
    };
    // As for each queue, table and stream: a service that can't be read links nothing.
    let (secrets, databases, systems) = (tolerant(secrets), tolerant(databases), tolerant(systems));
    let (buckets, queues, tables, streams, secrets, databases, systems) = tokio::try_join!(
        buckets, queues, tables, streams, secrets, databases, systems
    )?;
    let links = [
        buckets, queues, tables, streams, secrets, databases, systems,
    ]
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|(from, key)| encrypted(Some(&from), key.as_deref()))
    .collect();
    Ok((vec![], links))
}

/// The rules of these security groups that let another group in.
async fn group_rules(c: &Clients, ids: BTreeSet<String>) -> R<Vec<GroupRule>> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let groups = all!(
        c.ec2
            .describe_security_groups()
            .set_group_ids(Some(ids.into_iter().collect()))
    );
    let mut out = Vec::new();
    for g in &groups {
        for p in g.ip_permissions() {
            let label = permission_label(
                p.ip_protocol().unwrap_or_default(),
                p.from_port(),
                p.to_port(),
            );
            for pair in p.user_id_group_pairs() {
                out.push(GroupRule {
                    group: g.group_id().unwrap_or_default().to_owned(),
                    from_group: pair.group_id().unwrap_or_default().to_owned(),
                    label: label.clone(),
                });
            }
        }
    }
    Ok(out)
}

impl AwsTagStore {
    pub(super) async fn read_wiring(&self, all: &[TaggedResource]) -> R<Wiring> {
        let c = self.clients().await?;
        let nodes = Nodes::new(all);
        let none = || async { Ok::<Piece, TagsError>((vec![], vec![])) };
        let (subnets, pieces) = tokio::try_join!(
            async {
                if nodes.has("ec2", &["subnet"]) {
                    subnets(&c).await
                } else {
                    Ok(HashMap::new())
                }
            },
            async {
                let has = |service: &str, kinds: &[&str]| nodes.has(service, kinds);
                let (a, b, d, e, f, g, h) = tokio::try_join!(
                    async {
                        if has("ec2", &["instance"]) {
                            instances(&c).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("elasticloadbalancing", &["loadbalancer"]) {
                            load_balancers(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("elasticloadbalancing", &["targetgroup"]) {
                            target_groups(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("rds", &["db", "cluster"]) {
                            databases(&c).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has(
                            "elasticache",
                            &["replicationgroup", "cluster", "serverlesscache"],
                        ) {
                            caches(&c).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("lambda", &["function"]) {
                            functions(&c).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("events", &["rule"]) {
                            rules_of(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                )?;
                let (i, j, k, l, m) = tokio::try_join!(
                    async {
                        if has("ec2", &["natgateway"]) {
                            nat_gateways(&c).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("autoscaling", &["auto-scaling-group"]) {
                            auto_scaling_groups(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("sns", &["topic"]) {
                            topics(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("cloudfront", &["distribution"]) || has("route53", &["hostedzone"]) {
                            edges(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("apigateway", &["api"]) {
                            http_apis(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                )?;
                let (n, o) = tokio::try_join!(
                    async {
                        if has("elasticfilesystem", &["file-system"]) {
                            file_systems(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                    async {
                        if has("kms", &["key"]) {
                            encryption(&c, &nodes).await
                        } else {
                            none().await
                        }
                    },
                )?;
                Ok::<_, TagsError>(vec![a, b, d, e, f, g, h, i, j, k, l, m, n, o])
            },
        )?;
        let (places, links): (Vec<_>, Vec<_>) = pieces.into_iter().unzip();
        let places: Vec<Place> = places.concat();
        let ids = places
            .iter()
            .filter(|p| nodes.holds(&p.arn))
            .flat_map(|p| p.group_ids.iter().filter(|g| !g.is_empty()).cloned())
            .collect();
        let group_rules = group_rules(&c, ids).await?;
        Ok(Wiring {
            subnets,
            places,
            links: links.concat(),
            group_rules,
        })
    }
}
