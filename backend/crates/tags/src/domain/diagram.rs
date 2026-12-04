//! Pure rules of the diagram: labels, and links matched to the tagged resources. The same as the
//! Next.js API's.

use std::{
    collections::{BTreeSet, HashMap},
    sync::LazyLock,
};

use regex::Regex;

use super::{DiagramLink, DiagramNode, Place, TagDiagram, TaggedResource, Wiring, rules};

/// A security group rule as a label: "TCP 5432", "TCP 80-90", "All traffic".
pub fn permission_label(protocol: &str, from: Option<i32>, to: Option<i32>) -> String {
    if protocol == "-1" {
        return "All traffic".to_owned();
    }
    let name = protocol.to_uppercase();
    match (from, to) {
        (None | Some(-1), _) => name,
        (Some(f), Some(t)) if f != t => format!("{name} {f}-{t}"),
        (Some(f), _) => format!("{name} {f}"),
    }
}

/// A listener as a label: "HTTP :80".
pub fn listener_label(protocol: &str, port: Option<i32>) -> String {
    match port.filter(|p| *p != 0) {
        Some(p) => format!("{protocol} :{p}").trim().to_owned(),
        None => protocol.to_owned(),
    }
}

/// The event bus and the name of a rule from its ID: `name` is on the default bus, `bus/name` on
/// its own.
pub fn bus_and_rule(id: &str) -> (&str, &str) {
    match id.rfind('/') {
        Some(cut) => (&id[..cut], &id[cut + 1..]),
        None => ("default", id),
    }
}

/// A DNS name as an alias or origin names it: lowercase, without the final dot or the
/// `dualstack.` prefix.
pub fn plain_dns(name: Option<&str>) -> String {
    let lower = name.unwrap_or_default().to_lowercase();
    let trimmed = lower.strip_suffix('.').unwrap_or(&lower);
    trimmed
        .strip_prefix("dualstack.")
        .unwrap_or(trimmed)
        .to_owned()
}

static S3_DOMAIN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(.+)\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$").expect("a valid pattern")
});

/// The bucket an S3 origin's domain names: `<bucket>.s3.<region>.amazonaws.com` or
/// `<bucket>.s3.amazonaws.com`.
pub fn bucket_of_domain(domain: &str) -> Option<String> {
    let plain = plain_dns(Some(domain));
    S3_DOMAIN
        .captures(&plain)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_owned())
}

static INVOKE_URI: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"functions/(arn:[^/]+)/invocations").expect("a valid pattern"));

/// The function an integration calls: its invoke ARN
/// (`…:lambda:path/2015-03-31/functions/<arn>/invocations`) or the function's ARN.
pub fn function_of_uri(uri: Option<&str>) -> Option<String> {
    let uri = uri.filter(|u| !u.is_empty())?;
    let arn = INVOKE_URI
        .captures(uri)
        .and_then(|c| c.get(1))
        .map_or(uri, |m| m.as_str());
    Some(arn.to_owned())
}

/// An alias record's routing as a label: "primary" or "secondary" (failover), "weighted", or
/// nothing (simple).
pub fn alias_label(failover: Option<&str>, weight: Option<i64>) -> String {
    match (failover.filter(|f| !f.is_empty()), weight) {
        (Some(f), _) => f.to_lowercase(),
        (None, Some(_)) => "weighted".to_owned(),
        (None, None) => String::new(),
    }
}

fn sorted(list: &[String]) -> Vec<String> {
    list.iter()
        .filter(|s| !s.is_empty())
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

/// The tagged resources with where they sit, and the links between them: ends that aren't
/// tagged resources are left out, and so is a resource linked to itself.
pub fn diagram(resources: Vec<TaggedResource>, wiring: Wiring) -> TagDiagram {
    let by_key: HashMap<(String, String, String), String> = resources
        .iter()
        .map(|r| {
            let key = (r.service.clone(), r.kind.clone(), r.id.clone());
            (key, r.arn.clone())
        })
        .collect();
    let resolve = |arn: &str| {
        let p = rules::parse_arn(arn);
        by_key.get(&(p.service, p.kind, p.id)).cloned()
    };

    let mut places: HashMap<String, Place> = HashMap::new();
    for place in wiring.places {
        if let Some(arn) = resolve(&place.arn) {
            places.insert(
                arn.clone(),
                Place {
                    arn,
                    subnet_ids: sorted(&place.subnet_ids),
                    group_ids: sorted(&place.group_ids),
                },
            );
        }
    }

    let mut links: BTreeSet<DiagramLink> = BTreeSet::new();
    for l in wiring.links {
        if let (Some(from), Some(to)) = (resolve(&l.from), resolve(&l.to))
            && from != to
        {
            links.insert(DiagramLink { from, to, ..l });
        }
    }
    // A security group rule that lets group A in to group B links what has A to what has B.
    let holders = |group: &str| -> Vec<&String> {
        places
            .values()
            .filter(|p| p.group_ids.iter().any(|g| g == group))
            .map(|p| &p.arn)
            .collect()
    };
    for rule in &wiring.group_rules {
        for from in holders(&rule.from_group) {
            for to in holders(&rule.group) {
                if from != to {
                    links.insert(DiagramLink {
                        from: from.clone(),
                        to: to.clone(),
                        kind: "network".to_owned(),
                        label: rule.label.clone(),
                    });
                }
            }
        }
    }

    let nodes = resources
        .into_iter()
        .map(|r| {
            let subnet = (r.service == "ec2" && r.kind == "subnet")
                .then(|| wiring.subnets.get(&r.id))
                .flatten();
            DiagramNode {
                subnet_ids: places
                    .get(&r.arn)
                    .map(|p| p.subnet_ids.clone())
                    .unwrap_or_default(),
                zone: subnet.and_then(|s| s.zone.clone()),
                public: subnet.map(|s| s.public),
                arn: r.arn,
                service: r.service,
                kind: r.kind,
                id: r.id,
                name: r.name,
                vpc_id: r.vpc_id,
            }
        })
        .collect();
    TagDiagram {
        nodes,
        links: links.into_iter().collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{GroupRule, SubnetFact};

    fn resource(arn: &str) -> TaggedResource {
        let p = rules::parse_arn(arn);
        TaggedResource {
            arn: arn.into(),
            name: p.id.clone(),
            service: p.service,
            kind: p.kind,
            id: p.id,
            vpc_id: None,
            tags: Default::default(),
        }
    }

    fn link(from: &str, to: &str, kind: &str, label: &str) -> DiagramLink {
        DiagramLink {
            from: from.into(),
            to: to.into(),
            kind: kind.into(),
            label: label.into(),
        }
    }

    #[test]
    fn labels() {
        assert_eq!(permission_label("tcp", Some(5432), Some(5432)), "TCP 5432");
        assert_eq!(permission_label("tcp", Some(80), Some(90)), "TCP 80-90");
        assert_eq!(permission_label("-1", None, None), "All traffic");
        assert_eq!(permission_label("icmp", Some(-1), Some(-1)), "ICMP");
        assert_eq!(listener_label("HTTP", Some(80)), "HTTP :80");
        assert_eq!(listener_label("HTTP", None), "HTTP");
        assert_eq!(bus_and_rule("shop/big"), ("shop", "big"));
        assert_eq!(bus_and_rule("nightly"), ("default", "nightly"));
        assert_eq!(alias_label(Some("PRIMARY"), None), "primary");
        assert_eq!(alias_label(None, Some(0)), "weighted");
        assert_eq!(alias_label(None, None), "");
    }

    #[test]
    fn dns_names_buckets_and_functions() {
        assert_eq!(plain_dns(Some("Shop.Example.")), "shop.example");
        assert_eq!(
            plain_dns(Some("dualstack.web-1.us-east-1.elb.amazonaws.com.")),
            "web-1.us-east-1.elb.amazonaws.com"
        );
        assert_eq!(plain_dns(None), "");
        assert_eq!(
            bucket_of_domain("edge-assets.s3.us-east-1.amazonaws.com").as_deref(),
            Some("edge-assets")
        );
        assert_eq!(
            bucket_of_domain("edge-assets.s3.amazonaws.com").as_deref(),
            Some("edge-assets")
        );
        assert_eq!(
            bucket_of_domain("my.site.s3-website-us-east-1.amazonaws.com").as_deref(),
            Some("my.site")
        );
        assert_eq!(
            bucket_of_domain("Edge-Assets.S3.amazonaws.com.").as_deref(),
            Some("edge-assets")
        );
        assert_eq!(bucket_of_domain("web-1.us-east-1.elb.amazonaws.com"), None);
        assert_eq!(bucket_of_domain("s3.amazonaws.com"), None);
        let arn = "arn:aws:lambda:us-east-1:0:function:orders";
        assert_eq!(
            function_of_uri(Some(&format!(
                "arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/{arn}/invocations"
            )))
            .as_deref(),
            Some(arn)
        );
        assert_eq!(function_of_uri(Some(arn)).as_deref(), Some(arn));
        assert_eq!(function_of_uri(Some("")), None);
        assert_eq!(function_of_uri(None), None);
    }

    #[test]
    fn links_match_tagged_resources_and_security_groups() {
        let lb = "arn:aws:elasticloadbalancing:us-east-1:0:loadbalancer/app/web/1";
        let tg = "arn:aws:elasticloadbalancing:us-east-1:0:targetgroup/web/9";
        let vm = "arn:aws:ec2:us-east-1:0:instance/i-1";
        let db = "arn:aws:rds:us-east-1:0:db:main";
        let subnet = "arn:aws:ec2:us-east-1:0:subnet/subnet-1";
        let place = |arn: &str, subnets: &[&str], groups: &[&str]| Place {
            arn: arn.into(),
            subnet_ids: subnets.iter().map(|s| (*s).into()).collect(),
            group_ids: groups.iter().map(|s| (*s).into()).collect(),
        };
        let wiring = Wiring {
            subnets: [(
                "subnet-1".to_owned(),
                SubnetFact {
                    zone: Some("us-east-1a".into()),
                    public: true,
                },
            )]
            .into(),
            places: vec![
                place(
                    "arn:aws:ec2:::instance/i-1",
                    &["subnet-1", "subnet-1"],
                    &["sg-web"],
                ),
                place(db, &["subnet-3", "subnet-2"], &["sg-db"]),
                place(
                    "arn:aws:ec2:::instance/i-untagged",
                    &["subnet-1"],
                    &["sg-web"],
                ),
            ],
            links: vec![
                link(lb, tg, "listener", "HTTP :80"),
                link(lb, tg, "listener", "HTTP :80"),
                link(tg, "arn:aws:ec2:::instance/i-1", "target", "port 80"),
                link(tg, "arn:aws:ec2:::instance/i-gone", "target", ""),
            ],
            group_rules: vec![
                GroupRule {
                    group: "sg-db".into(),
                    from_group: "sg-web".into(),
                    label: "TCP 5432".into(),
                },
                GroupRule {
                    group: "sg-web".into(),
                    from_group: "sg-web".into(),
                    label: "All traffic".into(),
                },
            ],
        };
        let got = diagram(
            vec![
                resource(lb),
                resource(tg),
                resource(vm),
                resource(db),
                resource(subnet),
            ],
            wiring,
        );
        assert_eq!(
            got.links,
            vec![
                // Sorted by their ends' ARNs.
                link(vm, db, "network", "TCP 5432"),
                link(lb, tg, "listener", "HTTP :80"),
                link(tg, vm, "target", "port 80"),
            ]
        );
        let node = |arn: &str| got.nodes.iter().find(|n| n.arn == arn).unwrap();
        assert_eq!(node(vm).subnet_ids, vec!["subnet-1"]);
        assert_eq!(node(db).subnet_ids, vec!["subnet-2", "subnet-3"]);
        assert_eq!(node(subnet).zone.as_deref(), Some("us-east-1a"));
        assert_eq!(node(subnet).public, Some(true));
        assert_eq!(node(vm).public, None);
    }
}
