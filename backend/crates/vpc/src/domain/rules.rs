//! Pure VPC rules, unit tested.

use super::{
    Association, Cache, LoadBalancer, NewRule, RouteTable, SubnetKind, TargetType, cidr::Cidr,
};

type Check = Result<(), &'static str>;

/// `prefix` is the part before the dash: vpc, subnet, rtb, sg, sgr.
pub fn is_id(prefix: &str, id: &str) -> bool {
    id.strip_prefix(prefix)
        .and_then(|rest| rest.strip_prefix('-'))
        .is_some_and(|rest| {
            !rest.is_empty()
                && rest
                    .bytes()
                    .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase())
        })
}

/// A CIDR whose size is allowed, with host bits cleared.
pub fn sized_cidr(text: &str, min: u32, max: u32) -> Result<Cidr, String> {
    let cidr = Cidr::parse(text.trim())
        .ok_or_else(|| "Enter an IPv4 CIDR, such as 10.0.0.0/16".to_owned())?;
    if (min..=max).contains(&cidr.prefix) {
        Ok(cidr)
    } else {
        Err(format!("The size must be between /{min} and /{max}"))
    }
}

/// A load balancer's interfaces are described as "ELB app/<name>/<id>", the end of its ARN.
pub fn balancer_of(description: &str, all: &[LoadBalancer]) -> Option<String> {
    let suffix = format!(":loadbalancer/{}", description.strip_prefix("ELB ")?);
    all.iter()
        .find(|l| l.arn.ends_with(&suffix))
        .map(|l| l.arn.clone())
}

/// Their interfaces are described as "ElastiCache <cluster>-<node>", where the cluster is a node of
/// a group or stands alone.
pub fn cache_of<'a>(description: &str, all: &'a [Cache]) -> Option<&'a Cache> {
    let (member, node) = description.strip_prefix("ElastiCache ")?.rsplit_once('-')?;
    let is_node = node.len() == 4 && node.bytes().all(|b| b.is_ascii_digit());
    all.iter()
        .find(|c| is_node && c.member_ids.iter().any(|id| id == member))
}

pub fn target_type(target: &str) -> TargetType {
    if target == "local" {
        TargetType::Local
    } else if target.starts_with("igw-") {
        TargetType::InternetGateway
    } else if target.starts_with("nat-") {
        TargetType::NatGateway
    } else if target.starts_with("vpce-") {
        TargetType::Endpoint
    } else {
        TargetType::Other
    }
}

/// A route to a deleted gateway stays as a blackhole, so only an active default route counts.
pub fn subnet_kind(table: Option<&RouteTable>) -> SubnetKind {
    let route = table.and_then(|t| {
        t.routes
            .iter()
            .find(|r| r.destination == "0.0.0.0/0" && r.state == "active")
    });
    match route.map(|r| r.target_type) {
        None => SubnetKind::Isolated,
        Some(TargetType::InternetGateway) => SubnetKind::Public,
        Some(_) => SubnetKind::Private,
    }
}

pub fn validate_group_name(name: &str) -> Check {
    if name.is_empty() {
        return Err("Enter a name");
    }
    if name.len() > 255 {
        return Err("At most 255 characters");
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || " ._-:/()#,@[]+=&;{}!$*".contains(c))
    {
        return Err("Use letters, digits, spaces and ._-:/()#,@[]+=&;{}!$*");
    }
    if name.starts_with("sg-") {
        return Err("A name can't start with sg-");
    }
    Ok(())
}

/// Returns the field at fault and what to tell the user.
pub fn validate_rule(rule: &NewRule) -> Result<(), (&'static str, &'static str)> {
    let in_range = |p: Option<i32>| p.is_none_or(|p| (0..=65535).contains(&p));
    if !in_range(rule.from_port) {
        return Err(("fromPort", "Ports: 0–65535"));
    }
    if !in_range(rule.to_port) {
        return Err(("toPort", "Ports: 0–65535"));
    }
    if !is_id("sg", &rule.peer) && Cidr::parse(&rule.peer).is_none() {
        return Err(("peer", "Enter an IPv4 CIDR or a security group ID"));
    }
    if rule.protocol == "tcp" || rule.protocol == "udp" {
        match (rule.from_port, rule.to_port) {
            (Some(from), Some(to)) if from > to => {
                return Err(("fromPort", "The first port can't be above the last"));
            }
            (Some(_), Some(_)) => {}
            _ => return Err(("fromPort", "Enter a port range")),
        }
    }
    Ok(())
}

#[derive(Debug, PartialEq)]
pub enum TableChange {
    None,
    Associate(String),
    Replace { association: String, table: String },
    Disassociate(String),
}

/// Re-associating fails in EC2, so an existing association is replaced. No table: use the main one.
pub fn table_change(current: Option<&Association>, wanted: Option<&str>) -> TableChange {
    match (current, wanted) {
        (None, None) => TableChange::None,
        (None, Some(table)) => TableChange::Associate(table.to_owned()),
        (Some(a), None) => TableChange::Disassociate(a.id.clone()),
        (Some(a), Some(table)) if a.route_table_id == table => TableChange::None,
        (Some(a), Some(table)) => TableChange::Replace {
            association: a.id.clone(),
            table: table.to_owned(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{CacheKind, Direction, Route};

    fn table(target: &str, state: &str) -> RouteTable {
        let route = |destination: &str, target: &str, state: &str| Route {
            destination: destination.into(),
            target: target.into(),
            target_type: target_type(target),
            state: state.into(),
        };
        RouteTable {
            id: "rtb-1".into(),
            name: None,
            main: false,
            subnet_ids: vec![],
            routes: vec![
                route("10.0.0.0/16", "local", "active"),
                route("0.0.0.0/0", target, state),
            ],
        }
    }

    #[test]
    fn classifies_subnets_by_active_default_route() {
        assert_eq!(
            subnet_kind(Some(&table("igw-1", "active"))),
            SubnetKind::Public
        );
        assert_eq!(
            subnet_kind(Some(&table("nat-1", "active"))),
            SubnetKind::Private
        );
        assert_eq!(
            subnet_kind(Some(&table("igw-1", "blackhole"))),
            SubnetKind::Isolated
        );
        assert_eq!(subnet_kind(None), SubnetKind::Isolated);
    }

    #[test]
    fn checks_ids() {
        assert!(is_id("vpc", "vpc-00000000000000001"));
        for bad in ["vpc-", "vpc", "subnet-1", "vpc-../x", "vpc-A", "sgr-1"] {
            assert!(!is_id("vpc", bad), "{bad}");
        }
        assert!(!is_id("sg", "sgr-1"));
    }

    #[test]
    fn checks_cidr_sizes() {
        assert!(sized_cidr(" 10.0.0.0/16 ", 16, 28).is_ok());
        assert!(sized_cidr("10.0.0.0/8", 16, 28).is_err());
        assert!(sized_cidr("10.0.0.0/29", 16, 28).is_err());
    }

    #[test]
    fn checks_rules() {
        let rule = |protocol: &str, from, to, peer: &str| NewRule {
            direction: Direction::Inbound,
            protocol: protocol.into(),
            from_port: from,
            to_port: to,
            peer: peer.into(),
            description: String::new(),
        };
        let field = |r: NewRule| validate_rule(&r).err().map(|e| e.0);
        assert_eq!(field(rule("tcp", Some(443), Some(443), "0.0.0.0/0")), None);
        assert_eq!(field(rule("all", None, None, "sg-1")), None);
        assert_eq!(
            field(rule("tcp", None, None, "0.0.0.0/0")),
            Some("fromPort")
        );
        assert_eq!(
            field(rule("udp", Some(9), Some(8), "0.0.0.0/0")),
            Some("fromPort")
        );
        assert_eq!(
            field(rule("tcp", Some(1), Some(70000), "0.0.0.0/0")),
            Some("toPort")
        );
        assert_eq!(field(rule("icmp", None, None, "anyone")), Some("peer"));
    }

    #[test]
    fn plans_route_table_changes() {
        let current = Association {
            id: "a".into(),
            route_table_id: "rtb-1".into(),
        };
        assert_eq!(table_change(None, None), TableChange::None);
        assert_eq!(
            table_change(None, Some("rtb-1")),
            TableChange::Associate("rtb-1".into())
        );
        assert_eq!(
            table_change(Some(&current), Some("rtb-1")),
            TableChange::None
        );
        assert_eq!(
            table_change(Some(&current), Some("rtb-2")),
            TableChange::Replace {
                association: "a".into(),
                table: "rtb-2".into()
            }
        );
        assert_eq!(
            table_change(Some(&current), None),
            TableChange::Disassociate("a".into())
        );
    }

    #[test]
    fn checks_group_names() {
        assert!(validate_group_name("web servers (prod)").is_ok());
        for bad in ["", "sg-x", "é", "a|b"] {
            assert!(validate_group_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn matches_an_interface_to_its_load_balancer() {
        let lb = |name: &str, id: &str| LoadBalancer {
            arn: format!(
                "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/{name}/{id}"
            ),
            name: name.into(),
            kind: "application".into(),
            scheme: "internal".into(),
            state: "active".into(),
            subnet_ids: vec![],
        };
        let all = [lb("web", "aaaa"), lb("my-web", "bbbb")];
        assert_eq!(
            balancer_of("ELB app/my-web/bbbb", &all),
            Some(all[1].arn.clone())
        );
        assert_eq!(balancer_of("ELB app/web/bbbb", &all), None);
        assert_eq!(balancer_of("ELB web/aaaa", &all), None);
        assert_eq!(balancer_of("Interface for a Lambda", &all), None);
        assert_eq!(balancer_of("", &all), None);
    }

    #[test]
    fn finds_the_cache_of_an_interface() {
        let cache = |id: &str, members: &[&str]| Cache {
            id: id.into(),
            kind: CacheKind::Group,
            engine: "valkey".into(),
            status: "available".into(),
            subnet_ids: vec![],
            vpc_id: "vpc-1".into(),
            member_ids: members.iter().map(|m| m.to_string()).collect(),
        };
        let all = [cache("a", &["a-001", "a-002"]), cache("b", &["b-0001-001"])];
        let id = |text| cache_of(text, &all).map(|c| c.id.as_str());
        assert_eq!(id("ElastiCache a-002-0001"), Some("a"));
        assert_eq!(id("ElastiCache b-0001-001-0001"), Some("b"));
        assert_eq!(id("ElastiCache a-001"), None);
        assert_eq!(id("ElastiCache c-001-0001"), None);
        assert_eq!(id("Interface for a Lambda"), None);
    }
}
