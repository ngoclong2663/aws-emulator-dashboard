//! What the services say about where tagged resources sit and how they link. Only the kinds
//! present are read.

use std::collections::{BTreeSet, HashMap, HashSet};

use aws_sdk_elasticloadbalancingv2::types::Action;
use futures::future::try_join_all;
use shared::aws::{Clients, aws_failure};

use super::AwsTagStore;
use crate::{
    domain::{
        DiagramLink, GroupRule, Place, SubnetFact, TaggedResource, Wiring,
        diagram::{bus_and_rule, listener_label, permission_label},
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
                Ok::<_, TagsError>(vec![a, b, d, e, f, g, h])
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
