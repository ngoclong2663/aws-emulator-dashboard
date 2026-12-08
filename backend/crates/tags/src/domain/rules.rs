//! Pure rules: what an ARN names, which tags count, and the order. The same as the Next.js API's.

use std::collections::BTreeMap;

use super::{ArnParts, Found, TagSummary, TagValueCount, Tags};

/// The service, resource type and ID an ARN names.
/// `arn:aws:sqs:…:name` and `arn:aws:s3:::name` have no type; others are `type/id` or `type:id`.
pub fn parse_arn(arn: &str) -> ArnParts {
    let parts: Vec<&str> = arn.split(':').collect();
    let service = parts.get(2).copied().unwrap_or_default().to_owned();
    let resource = parts.get(5..).map(|p| p.join(":")).unwrap_or_default();
    let part = |kind: &str, id: String| ArnParts {
        service: service.clone(),
        kind: kind.to_owned(),
        id,
    };
    if service == "s3" {
        return part("bucket", resource);
    }
    if service == "sqs" {
        return part("queue", resource);
    }
    // A topic's ARN ends with its name; a subscription's adds its ID.
    if service == "sns" {
        let name = resource.split(':').next().unwrap_or_default().to_owned();
        return part("topic", name);
    }
    // autoScalingGroup:<uuid>:autoScalingGroupName/<name>: known by its name. Lowercase, as the
    // estimate API takes types.
    if service == "autoscaling" && resource.starts_with("autoScalingGroup:") {
        let name = resource.split("autoScalingGroupName/").nth(1);
        return part("auto-scaling-group", name.unwrap_or(&resource).to_owned());
    }
    // An HTTP API: arn:aws:apigateway:<region>::/apis/<id>.
    if service == "apigateway"
        && let Some(rest) = resource.strip_prefix("/apis/")
    {
        let id = rest.split('/').next().unwrap_or_default().to_owned();
        return part("api", id);
    }
    // A REST API: arn:aws:apigateway:<region>::/restapis/<id>.
    if service == "apigateway"
        && let Some(rest) = resource.strip_prefix("/restapis/")
    {
        let id = rest.split('/').next().unwrap_or_default().to_owned();
        return part("restapi", id);
    }
    let Some(cut) = resource.find(['/', ':']) else {
        return part(&resource, resource.clone());
    };
    let kind = &resource[..cut];
    let mut id = resource[cut + 1..].to_owned();
    // A role or user may have a path: its name is the last part.
    if service == "iam" {
        id = id.rsplit('/').next().unwrap_or_default().to_owned();
    }
    // A parameter in a hierarchy is named /a/b, and its ARN says parameter/a/b.
    if service == "ssm" && kind == "parameter" && id.contains('/') {
        id = format!("/{id}");
    }
    // A function's ARN may end with a version or alias.
    if service == "lambda" && kind == "function" {
        id = id.split(':').next().unwrap_or_default().to_owned();
    }
    part(kind, id)
}

/// The ID of the NAT gateway an ARN names, if it names one.
pub fn nat_gateway_id(arn: &str) -> Option<String> {
    let p = parse_arn(arn);
    (p.service == "ec2" && p.kind == "natgateway").then_some(p.id)
}

/// Whether an ARN names a KMS key.
pub fn is_key(arn: &str) -> bool {
    let p = parse_arn(arn);
    p.service == "kms" && p.kind == "key"
}

/// A KMS key state that means the key is gone: it waits to be deleted.
pub fn key_is_gone(state: &str) -> bool {
    matches!(state, "PendingDeletion" | "PendingReplicaDeletion")
}

/// The `Name` tag, else the service's own name (a security group's), else one from the ID: a load
/// balancer's or target group's own, its load balancer's for a listener or rule, a rule's last part.
pub fn name_of(parts: &ArnParts, tags: &Tags, own_name: Option<&str>) -> String {
    if let Some(name) = tags.get("Name").filter(|n| !n.is_empty()) {
        return name.clone();
    }
    if let Some(name) = own_name.filter(|n| !n.is_empty()) {
        return name.to_owned();
    }
    let id = parts.id.as_str();
    let pieces: Vec<&str> = id.split('/').collect();
    match (parts.service.as_str(), parts.kind.as_str()) {
        ("elasticloadbalancing", "loadbalancer") => pieces.get(1).unwrap_or(&id).to_string(),
        ("elasticloadbalancing", "targetgroup") => pieces.first().unwrap_or(&id).to_string(),
        ("elasticloadbalancing", "listener") => {
            format!("{} listener", pieces.get(1).unwrap_or(&id))
        }
        ("elasticloadbalancing", "listener-rule") => {
            format!("{} rule", pieces.get(1).unwrap_or(&id))
        }
        ("events", "rule") => pieces.last().unwrap_or(&id).to_string(),
        _ => id.to_owned(),
    }
}

/// Tags AWS sets itself (`aws:…`) can't be chosen or changed: the picker leaves them out.
pub fn is_user_tag(key: &str) -> bool {
    !key.starts_with("aws:")
}

/// Any value of the key when `value` is None.
pub fn has_tag(tags: &Tags, key: &str, value: Option<&str>) -> bool {
    tags.get(key)
        .is_some_and(|v| value.is_none_or(|want| v == want))
}

/// Every user tag in use, with how many resources have each value. Sorted by key, then value.
pub fn summarize(all: &[Found]) -> Vec<TagSummary> {
    let mut counts: BTreeMap<&str, BTreeMap<&str, usize>> = BTreeMap::new();
    for found in all {
        for (key, value) in &found.tags {
            if is_user_tag(key) {
                *counts.entry(key).or_default().entry(value).or_default() += 1;
            }
        }
    }
    counts
        .into_iter()
        .map(|(key, values)| TagSummary {
            key: key.to_owned(),
            values: values
                .into_iter()
                .map(|(value, count)| TagValueCount {
                    value: value.to_owned(),
                    count,
                })
                .collect(),
        })
        .collect()
}

/// One entry per ARN, without untagged ones. A later entry's tags win; a known VPC is kept.
pub fn merge(lists: Vec<Vec<Found>>) -> Vec<Found> {
    let mut by_arn: BTreeMap<String, Found> = BTreeMap::new();
    for found in lists.into_iter().flatten() {
        if found.arn.is_empty() || found.tags.is_empty() {
            continue;
        }
        let vpc_id = found
            .vpc_id
            .clone()
            .or_else(|| by_arn.get(&found.arn).and_then(|f| f.vpc_id.clone()));
        by_arn.insert(found.arn.clone(), Found { vpc_id, ..found });
    }
    by_arn.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags(pairs: &[(&str, &str)]) -> Tags {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    fn parts(arn: &str) -> (String, String, String) {
        let p = parse_arn(arn);
        (p.service, p.kind, p.id)
    }

    #[test]
    fn arns_of_each_shape() {
        let t = |s: &str, k: &str, i: &str| (s.to_owned(), k.to_owned(), i.to_owned());
        assert_eq!(
            parts("arn:aws:s3:::tf-demo-assets"),
            t("s3", "bucket", "tf-demo-assets")
        );
        assert_eq!(
            parts("arn:aws:sqs:us-east-1:0:jobs"),
            t("sqs", "queue", "jobs")
        );
        assert_eq!(
            parts("arn:aws:ec2:us-east-1:0:vpc/vpc-1"),
            t("ec2", "vpc", "vpc-1")
        );
        assert_eq!(
            parts("arn:aws:rds:us-east-1:0:db:tf-demo"),
            t("rds", "db", "tf-demo")
        );
        assert_eq!(
            parts("arn:aws:lambda:us-east-1:0:function:w:3"),
            t("lambda", "function", "w")
        );
        assert_eq!(
            parts("arn:aws:iam::0:role/svc/app"),
            t("iam", "role", "app")
        );
        assert_eq!(
            parts("arn:aws:ssm:us-east-1:0:parameter/a/b"),
            t("ssm", "parameter", "/a/b")
        );
        assert_eq!(
            parts("arn:aws:ssm:us-east-1:0:parameter/plain"),
            t("ssm", "parameter", "plain")
        );
        assert_eq!(
            parts("arn:aws:events:us-east-1:0:rule/shop/big"),
            t("events", "rule", "shop/big")
        );
        assert_eq!(
            parts("arn:aws:elasticache:us-east-1:0:replicationgroup:tf"),
            t("elasticache", "replicationgroup", "tf")
        );
        assert_eq!(
            parts("arn:aws:sns:us-east-1:0:alerts"),
            t("sns", "topic", "alerts")
        );
        assert_eq!(
            parts("arn:aws:sns:us-east-1:0:alerts:7f1c-sub"),
            t("sns", "topic", "alerts")
        );
        assert_eq!(
            parts(
                "arn:aws:autoscaling:us-east-1:0:autoScalingGroup:1a2b:autoScalingGroupName/edge-web"
            ),
            t("autoscaling", "auto-scaling-group", "edge-web")
        );
        assert_eq!(
            parts("arn:aws:autoscaling:us-east-1:0:autoScalingGroup:1a2b"),
            t("autoscaling", "auto-scaling-group", "autoScalingGroup:1a2b")
        );
        assert_eq!(
            parts("arn:aws:autoscaling:us-east-1:0:scalingPolicy:1:autoScalingGroupName/g"),
            t("autoscaling", "scalingPolicy", "1:autoScalingGroupName/g")
        );
        assert_eq!(
            parts("arn:aws:apigateway:us-east-1::/apis/a1b2c3"),
            t("apigateway", "api", "a1b2c3")
        );
        assert_eq!(
            parts("arn:aws:apigateway:us-east-1::/apis/a1b2c3/stages/$default"),
            t("apigateway", "api", "a1b2c3")
        );
        assert_eq!(
            parts("arn:aws:apigateway:us-east-1::/restapis/r1s2t3"),
            t("apigateway", "restapi", "r1s2t3")
        );
        assert_eq!(
            parts("arn:aws:cloudfront::0:distribution/E1"),
            t("cloudfront", "distribution", "E1")
        );
        assert_eq!(
            parts("arn:aws:route53:::hostedzone/Z1"),
            t("route53", "hostedzone", "Z1")
        );
        assert_eq!(
            parts("arn:aws:elasticfilesystem:us-east-1:0:file-system/fs-1a2b"),
            t("elasticfilesystem", "file-system", "fs-1a2b")
        );
        assert_eq!(
            parts("arn:aws:kinesis:us-east-1:0:stream/clicks-clicks"),
            t("kinesis", "stream", "clicks-clicks")
        );
        assert_eq!(
            parts("arn:aws:kms:us-east-1:0:key/1234abcd-12ab"),
            t("kms", "key", "1234abcd-12ab")
        );
        assert_eq!(
            parts("arn:aws:kms:us-east-1:0:alias/vault-key"),
            t("kms", "alias", "vault-key")
        );
    }

    #[test]
    fn keys_and_their_states() {
        assert!(is_key("arn:aws:kms:us-east-1:0:key/k-1"));
        assert!(!is_key("arn:aws:kms:us-east-1:0:alias/k"));
        assert!(!is_key("arn:aws:s3:::key"));
        assert!(key_is_gone("PendingDeletion"));
        assert!(key_is_gone("PendingReplicaDeletion"));
        assert!(!key_is_gone("Enabled"));
        assert!(!key_is_gone("Disabled"));
    }

    #[test]
    fn names_prefer_the_name_tag() {
        let lb = parse_arn("arn:aws:elasticloadbalancing:us-east-1:0:loadbalancer/app/web/1");
        assert_eq!(name_of(&lb, &tags(&[]), None), "web");
        assert_eq!(name_of(&lb, &tags(&[("Name", "front")]), None), "front");
        let l = parse_arn("arn:aws:elasticloadbalancing:us-east-1:0:listener/app/web/1/2");
        assert_eq!(name_of(&l, &tags(&[]), None), "web listener");
        let r = parse_arn("arn:aws:elasticloadbalancing:us-east-1:0:listener-rule/app/web/1/2/3");
        assert_eq!(name_of(&r, &tags(&[]), None), "web rule");
        let tg = parse_arn("arn:aws:elasticloadbalancing:us-east-1:0:targetgroup/web/9");
        assert_eq!(name_of(&tg, &tags(&[]), None), "web");
        let sg = parse_arn("arn:aws:ec2:us-east-1:0:security-group/sg-1");
        assert_eq!(name_of(&sg, &tags(&[]), Some("tf-lb")), "tf-lb");
        assert_eq!(name_of(&sg, &tags(&[]), None), "sg-1");
        let rule = parse_arn("arn:aws:events:us-east-1:0:rule/shop/big");
        assert_eq!(name_of(&rule, &tags(&[]), None), "big");
    }

    #[test]
    fn tag_matching() {
        let t = tags(&[("Project", "tf-demo"), ("Empty", "")]);
        assert!(has_tag(&t, "Project", None));
        assert!(has_tag(&t, "Project", Some("tf-demo")));
        assert!(!has_tag(&t, "Project", Some("other")));
        assert!(has_tag(&t, "Empty", Some("")));
        assert!(!has_tag(&t, "Missing", None));
    }

    #[test]
    fn summary_counts_user_tags_only() {
        let f = |arn: &str, t: &[(&str, &str)]| Found {
            arn: arn.into(),
            tags: tags(t),
            vpc_id: None,
        };
        let all = [
            f("a", &[("Project", "x"), ("aws:owner", "rds")]),
            f("b", &[("Project", "x")]),
            f("c", &[("Project", "y"), ("Env", "dev")]),
        ];
        let got = summarize(&all);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].key, "Env");
        assert_eq!(
            got[1].values[0],
            TagValueCount {
                value: "x".into(),
                count: 2
            }
        );
        assert_eq!(
            got[1].values[1],
            TagValueCount {
                value: "y".into(),
                count: 1
            }
        );
    }

    #[test]
    fn merge_drops_untagged_and_keeps_a_known_vpc() {
        let f = |arn: &str, t: &[(&str, &str)], vpc: Option<&str>| Found {
            arn: arn.into(),
            tags: tags(t),
            vpc_id: vpc.map(str::to_owned),
        };
        let got = merge(vec![
            vec![f("a", &[("P", "1")], Some("vpc-1")), f("b", &[], None)],
            vec![f("a", &[("P", "2")], None), f("", &[("P", "1")], None)],
        ]);
        assert_eq!(got, vec![f("a", &[("P", "2")], Some("vpc-1"))]);
    }
}
