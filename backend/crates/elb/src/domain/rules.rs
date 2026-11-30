//! Pure rules, the same as in `web/src/features/elb/schemas/elb-schemas.ts`.

use super::{Listener, Use};

fn is_hex(text: &str) -> bool {
    text.chars()
        .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

/// `arn:aws:elasticloadbalancing:<region>:<account>:<resource>`, split into the resource's parts.
fn resource_parts(arn: &str) -> Option<Vec<&str>> {
    let rest = arn.strip_prefix("arn:aws:elasticloadbalancing:")?;
    let (region, rest) = rest.split_once(':')?;
    let (account, resource) = rest.split_once(':')?;
    let region_ok = !region.is_empty()
        && region
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    let account_ok = account.len() == 12 && account.chars().all(|c| c.is_ascii_digit());
    (region_ok && account_ok).then(|| resource.split('/').collect())
}

fn is_name_and_id(name: &str, id: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        && id.len() == 16
        && is_hex(id)
}

pub fn is_load_balancer_arn(arn: &str) -> bool {
    matches!(resource_parts(arn).as_deref(),
        Some(["loadbalancer", "app" | "net" | "gwy", name, id]) if is_name_and_id(name, id))
}

pub fn is_target_group_arn(arn: &str) -> bool {
    matches!(resource_parts(arn).as_deref(),
        Some(["targetgroup", name, id]) if is_name_and_id(name, id))
}

pub fn is_listener_arn(arn: &str) -> bool {
    matches!(resource_parts(arn).as_deref(),
        Some(["listener", "app" | "net" | "gwy", name, id, listener])
            if is_name_and_id(name, id) && is_name_and_id(name, listener))
}

pub fn is_rule_arn(arn: &str) -> bool {
    matches!(resource_parts(arn).as_deref(),
        Some(["listener-rule", "app" | "net" | "gwy", name, id, listener, rule])
            if [id, listener, rule].iter().all(|part| is_name_and_id(name, part)))
}

/// `…/listener-rule/app/<name>/<lb>/<listener>/<rule>` → `…/listener/app/<name>/<lb>/<listener>`.
pub fn listener_of(rule_arn: &str) -> String {
    let listener = rule_arn.rsplit_once('/').map_or(rule_arn, |(head, _)| head);
    listener.replacen(":listener-rule/", ":listener/", 1)
}

/// What each rule's priority becomes, for those that change: the rules share out the priorities
/// they already have, so numbers chosen by infrastructure code stay. None when `order` isn't
/// exactly the rules there are.
pub fn reordered(rules: &[(String, u32)], order: &[String]) -> Option<Vec<(String, u32)>> {
    let mut seen: Vec<&String> = order.iter().collect();
    seen.sort();
    seen.dedup();
    let all_known = rules.iter().all(|(arn, _)| order.contains(arn));
    if order.len() != rules.len() || seen.len() != order.len() || !all_known {
        return None;
    }
    let mut priorities: Vec<u32> = rules.iter().map(|(_, p)| *p).collect();
    priorities.sort();
    let wanted = order.iter().cloned().zip(priorities);
    Some(wanted.filter(|pair| !rules.contains(pair)).collect())
}

/// `vpc-…`, `i-…`, `subnet-…` or `sg-…`.
pub fn is_id(prefix: &str, id: &str) -> bool {
    id.strip_prefix(prefix)
        .and_then(|rest| rest.strip_prefix('-'))
        .is_some_and(|hex| (8..=17).contains(&hex.len()) && is_hex(hex))
}

/// The rules that forward to a target group, on one load balancer.
pub fn uses_of(group: &str, load_balancer: &str, listeners: &[Listener]) -> Vec<Use> {
    let mut uses = Vec::new();
    for listener in listeners {
        for rule in &listener.rules {
            let groups = rule.actions.iter().flat_map(|a| &a.target_groups);
            uses.extend(groups.filter(|g| g.arn == group).map(|g| Use {
                load_balancer_arn: load_balancer.to_owned(),
                listener_arn: listener.arn.clone(),
                protocol: listener.protocol.clone(),
                port: listener.port,
                priority: rule.priority,
                weight: g.weight,
            }));
        }
    }
    uses
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Action, Rule, WeightedGroup};

    const LB: &str =
        "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/web/4f1bc3ffdc53ae66";
    const TG: &str =
        "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/web-1/7ed1b046da5d4594";

    #[test]
    fn tells_arns_apart() {
        assert!(is_load_balancer_arn(LB));
        assert!(is_load_balancer_arn(&LB.replace("/app/", "/net/")));
        assert!(is_target_group_arn(TG));
        assert!(!is_load_balancer_arn(TG));
        assert!(!is_target_group_arn(LB));
    }

    #[test]
    fn refuses_malformed_arns() {
        for bad in [
            String::new(),
            "bad".into(),
            format!("{LB}0"),
            LB.replace("/app/", "/lambda/"),
            LB.replace("000000000000", "1"),
            LB.replace("/web/", "//"),
            LB.replace("4f1b", "4F1B"),
            format!("{LB}/x"),
            LB.replace("elasticloadbalancing", "iam"),
        ] {
            assert!(!is_load_balancer_arn(&bad), "{bad}");
        }
    }

    #[test]
    fn checks_listener_arns() {
        let listener = LB.replace("loadbalancer/", "listener/") + "/e5f5b7c48cf07e8e";
        assert!(is_listener_arn(&listener));
        assert!(!is_listener_arn(LB));
        assert!(!is_listener_arn(&listener.replace("/e5f5b7c48cf07e8e", "")));
        assert!(!is_listener_arn(&format!("{listener}0")));
        assert!(!is_load_balancer_arn(&listener));
    }

    #[test]
    fn reads_rule_arns() {
        let listener = LB.replace("loadbalancer/", "listener/") + "/e5f5b7c48cf07e8e";
        let rule = listener.replace(":listener/", ":listener-rule/") + "/07b3b3d7a45aed9f";
        assert!(is_rule_arn(&rule));
        assert!(!is_rule_arn(&listener));
        assert!(!is_rule_arn(&format!("{rule}0")));
        assert!(!is_listener_arn(&rule));
        assert_eq!(listener_of(&rule), listener);
    }

    #[test]
    fn shares_out_the_same_priorities() {
        let rules = [("a", 10), ("b", 20), ("c", 30)].map(|(arn, p)| (arn.to_owned(), p));
        let to = |order: &[&str]| {
            let order: Vec<String> = order.iter().map(|o| (*o).to_owned()).collect();
            reordered(&rules, &order)
        };
        let pairs =
            |list: &[(&str, u32)]| Some(list.iter().map(|(a, p)| ((*a).to_owned(), *p)).collect());
        assert_eq!(to(&["a", "b", "c"]), Some(vec![]));
        assert_eq!(to(&["c", "b", "a"]), pairs(&[("c", 10), ("a", 30)]));
        assert_eq!(
            to(&["b", "c", "a"]),
            pairs(&[("b", 10), ("c", 20), ("a", 30)])
        );
        for stale in [
            vec!["a", "b"],
            vec!["a", "b", "x"],
            vec!["a", "a", "b"],
            vec!["a", "b", "c", "d"],
            vec![],
        ] {
            assert_eq!(to(&stale), None, "{stale:?}");
        }
    }

    #[test]
    fn checks_ids() {
        assert!(is_id("vpc", "vpc-00000000000000799"));
        assert!(is_id("i", "i-01acd14f68598a5c9"));
        assert!(!is_id("vpc", "vpc-1"));
        assert!(!is_id("vpc", "i-01acd14f68598a5c9"));
        assert!(!is_id("i", "i-01ACD14f68598a5c9"));
    }

    #[test]
    fn finds_every_rule_that_forwards_to_a_group() {
        let forward = |priority, groups: &[(&str, i32)]| Rule {
            arn: String::new(),
            priority,
            conditions: vec![],
            transforms: vec![],
            editable: true,
            actions: vec![Action {
                kind: "forward".into(),
                target_groups: groups
                    .iter()
                    .map(|(arn, weight)| WeightedGroup {
                        arn: (*arn).into(),
                        weight: *weight,
                    })
                    .collect(),
                redirect: None,
                fixed_response: None,
            }],
        };
        let listener = Listener {
            arn: "l".into(),
            protocol: "HTTP".into(),
            port: 80,
            ssl_policy: None,
            certificate_arns: vec![],
            rules: vec![
                forward(Some(1), &[("other", 1)]),
                forward(Some(2), &[(TG, 3), ("other", 1)]),
                forward(None, &[(TG, 1)]),
            ],
        };
        let uses = uses_of(TG, LB, &[listener]);
        let seen: Vec<_> = uses.iter().map(|u| (u.priority, u.weight)).collect();
        assert_eq!(seen, [(Some(2), 3), (None, 1)]);
    }
}
