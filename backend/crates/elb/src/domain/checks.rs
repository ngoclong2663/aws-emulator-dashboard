//! What a request must look like, the same rules as `web/src/features/elb/schemas/elb-schemas.ts`.

use super::{NewAction, NewHealthCheck, NewLoadBalancer, NewTarget, NewTargetGroup, rules};

pub type Problem = (&'static str, String);
type Check = Result<(), Problem>;

pub const NETWORK_ACTION: &str = "A network load balancer forwards to one target group";
pub const TCP_CHECK: &str = "HTTP and HTTPS groups are checked over HTTP or HTTPS";
const CONTENT_TYPES: [&str; 5] = [
    "text/plain",
    "text/css",
    "text/html",
    "application/javascript",
    "application/json",
];

fn ensure(ok: bool, field: &'static str, message: impl Into<String>) -> Check {
    if ok {
        Ok(())
    } else {
        Err((field, message.into()))
    }
}

fn one_of(value: &str, options: &[&str]) -> bool {
    options.contains(&value)
}

fn length(text: &str) -> usize {
    text.chars().count()
}

fn name(name: &str) -> Check {
    ensure(!name.is_empty(), "name", "Enter a name")?;
    ensure(length(name) <= 32, "name", "At most 32 characters")?;
    ensure(
        name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
        "name",
        "Use letters, digits and hyphens only",
    )?;
    ensure(
        !name.starts_with('-') && !name.ends_with('-'),
        "name",
        "Don't start or end with a hyphen",
    )
}

pub fn port(value: i32) -> Check {
    ensure((1..=65535).contains(&value), "port", "Port: 1–65535")
}

fn forward(a: &NewAction) -> Result<(), &'static str> {
    let groups = &a.target_groups;
    let is_weight = |w: f64| w.fract() == 0.0 && (0.0..=999.0).contains(&w);
    if groups.is_empty() {
        return Err("Choose a target group");
    }
    if groups.len() > 5 {
        return Err("At most 5 target groups");
    }
    if groups
        .iter()
        .any(|(arn, _)| !rules::is_target_group_arn(arn))
    {
        return Err("Choose a target group");
    }
    let mut arns: Vec<_> = groups.iter().map(|(arn, _)| arn).collect();
    arns.sort();
    arns.dedup();
    if arns.len() < groups.len() {
        return Err("Choose each target group once");
    }
    if groups.iter().any(|(_, w)| !is_weight(*w)) {
        return Err("Weight: 0–999");
    }
    if groups.iter().all(|(_, w)| *w == 0.0) {
        return Err("At least one weight must be above 0");
    }
    Ok(())
}

fn redirect(a: &NewAction) -> Result<(), &'static str> {
    let is_port = |p: &str| {
        (1..=5).contains(&p.len())
            && p.bytes().all(|b| b.is_ascii_digit())
            && p.parse::<u32>().is_ok_and(|n| (1..=65535).contains(&n))
    };
    if !one_of(&a.status_code, &["301", "302"]) {
        return Err("Choose 301 or 302");
    }
    if !one_of(&a.protocol, &["#{protocol}", "HTTP", "HTTPS"]) {
        return Err("Choose HTTP or HTTPS");
    }
    if a.port != "#{port}" && !is_port(&a.port) {
        return Err("Port: 1–65535");
    }
    if a.host.is_empty() || length(&a.host) > 128 {
        return Err("Host: 1–128 characters");
    }
    if !a.path.starts_with('/') || length(&a.path) > 128 {
        return Err("The path starts with / and has at most 128 characters");
    }
    if length(&a.query) > 128 {
        return Err("Query: at most 128 characters");
    }
    let same = a.protocol == "#{protocol}"
        && a.host == "#{host}"
        && a.port == "#{port}"
        && a.path == "/#{path}";
    if same {
        return Err("Change the protocol, host, port or path: this redirects to itself");
    }
    Ok(())
}

fn fixed(a: &NewAction) -> Result<(), &'static str> {
    let code = a.status_code.as_bytes();
    let is_code = code.len() == 3
        && matches!(code[0], b'2' | b'4' | b'5')
        && code.iter().all(u8::is_ascii_digit);
    if !is_code {
        return Err("Status code: 2xx, 4xx or 5xx");
    }
    if !one_of(&a.content_type, &CONTENT_TYPES) {
        return Err("Choose a content type");
    }
    if length(&a.body) > 1024 {
        return Err("Body: at most 1024 characters");
    }
    Ok(())
}

pub fn action(a: &NewAction) -> Check {
    let found = match a.kind.as_str() {
        "forward" => forward(a),
        "redirect" => redirect(a),
        "fixed-response" => fixed(a),
        _ => Err("Choose an action"),
    };
    found.map_err(|m| ("action", m.to_owned()))
}

/// AWS has no other action for TCP.
pub fn is_plain_forward(a: &NewAction) -> bool {
    a.kind == "forward" && a.target_groups.len() == 1
}

/// Every wrong field, with its first problem, so a form can show them all.
fn all(checks: impl IntoIterator<Item = Check>) -> Result<(), Vec<Problem>> {
    let mut problems: Vec<Problem> = Vec::new();
    for (field, message) in checks.into_iter().filter_map(Result::err) {
        if problems.iter().all(|(f, _)| *f != field) {
            problems.push((field, message));
        }
    }
    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems)
    }
}

pub fn load_balancer(l: &NewLoadBalancer) -> Result<(), Vec<Problem>> {
    let types = ["application", "network"];
    let schemes = ["internet-facing", "internal"];
    let (subnets, groups) = (&l.subnet_ids, &l.security_group_ids);
    let subnets_ok = !subnets.is_empty() && subnets.iter().all(|s| rules::is_id("subnet", s));
    let groups_ok = groups.iter().all(|g| rules::is_id("sg", g));
    let network = l.kind == "network";
    let not_internal = !l.name.starts_with("internal-");
    all([
        name(&l.name),
        ensure(not_internal, "name", "Don't start with internal-"),
        ensure(one_of(&l.kind, &types), "type", "Choose a type"),
        ensure(one_of(&l.scheme, &schemes), "scheme", "Choose a scheme"),
        ensure(subnets_ok, "subnetIds", "Choose a subnet"),
        ensure(subnets.len() <= 20, "subnetIds", "At most 20 subnets"),
        ensure(groups_ok, "securityGroupIds", "Choose a security group"),
        ensure(
            groups.len() <= 5,
            "securityGroupIds",
            "At most 5 security groups",
        ),
        port(l.port),
        action(&l.action),
        ensure(
            network || subnets.len() >= 2,
            "subnetIds",
            "Choose subnets in at least two zones",
        ),
        ensure(
            !network || groups.is_empty(),
            "securityGroupIds",
            "Network load balancers are created without security groups here",
        ),
        ensure(
            !network || is_plain_forward(&l.action),
            "action",
            NETWORK_ACTION,
        ),
    ])
}

/// The URL wouldn't change, so a browser would go round forever. The emulator and the form's own
/// check only see the parts that are left as they are, not a port that is named.
pub fn redirects_to_itself(a: &NewAction, listener_port: i32) -> bool {
    a.kind == "redirect"
        && one_of(&a.protocol, &["#{protocol}", "HTTP"])
        && (a.port == "#{port}" || a.port.parse() == Ok(listener_port))
        && a.host == "#{host}"
        && a.path == "/#{path}"
}

/// `200`, or `200-299,301`: three-digit codes and ranges, from 200 to 499.
fn matcher(text: &str) -> Check {
    let is_code = |c: &str| c.len() == 3 && c.bytes().all(|b| b.is_ascii_digit());
    let parts: Vec<&str> = text.split(',').flat_map(|p| p.splitn(2, '-')).collect();
    let shaped = parts.iter().all(|c| is_code(c));
    ensure(shaped, "matcher", "Enter codes or ranges of codes")?;
    let in_range = parts.iter().all(|c| ("200"..="499").contains(c));
    ensure(in_range, "matcher", "Codes from 200 to 499")
}

fn health_checks(h: &NewHealthCheck) -> Vec<Check> {
    let range = |value: i32, field, label: &str, min: i32, max: i32| {
        let message = format!("{label}: {min}–{max}");
        ensure((min..=max).contains(&value), field, message)
    };
    let protocols = ["HTTP", "HTTPS", "TCP"];
    let path_ok = h.path.starts_with('/') && h.path.bytes().all(|b| (0x21..=0x7e).contains(&b));
    let interval = range(h.interval, "interval", "Interval", 5, 300);
    let timeout = range(h.timeout, "timeout", "Timeout", 2, 120);
    // Compared only when both make sense on their own.
    let times_ok = interval.is_err() || timeout.is_err() || h.timeout < h.interval;
    vec![
        ensure(
            one_of(&h.protocol, &protocols),
            "checkProtocol",
            "Choose a protocol",
        ),
        ensure(length(&h.path) <= 1024, "path", "At most 1024 characters"),
        ensure(path_ok, "path", "Start with /, without spaces"),
        matcher(&h.matcher),
        interval,
        timeout,
        range(h.healthy_threshold, "healthyThreshold", "Successes", 2, 10),
        range(
            h.unhealthy_threshold,
            "unhealthyThreshold",
            "Failures",
            2,
            10,
        ),
        ensure(
            times_ok,
            "timeout",
            "The timeout must be shorter than the interval",
        ),
    ]
}

pub fn health_check(h: &NewHealthCheck) -> Result<(), Vec<Problem>> {
    all(health_checks(h))
}

pub fn target_group(g: &NewTargetGroup) -> Result<(), Vec<Problem>> {
    let types = ["instance", "ip"];
    let protocols = ["HTTP", "HTTPS", "TCP"];
    let mut checks = vec![
        name(&g.name),
        ensure(
            one_of(&g.target_type, &types),
            "targetType",
            "Choose what the targets are",
        ),
        ensure(
            one_of(&g.protocol, &protocols),
            "protocol",
            "Choose a protocol",
        ),
        port(g.port),
        ensure(rules::is_id("vpc", &g.vpc_id), "vpcId", "Choose a VPC"),
    ];
    checks.extend(health_checks(&g.health_check));
    checks.push(check_protocol(&g.protocol, &g.health_check.protocol));
    all(checks)
}

/// A listener's port and action.
pub fn listener(listener_port: i32, a: &NewAction) -> Result<(), Vec<Problem>> {
    all([port(listener_port), action(a)])
}

pub fn check_protocol(group: &str, check: &str) -> Check {
    let refused = one_of(group, &["HTTP", "HTTPS"]) && check == "TCP";
    ensure(!refused, "checkProtocol", TCP_CHECK)
}

pub fn targets(targets: &[NewTarget]) -> Check {
    ensure(!targets.is_empty(), "targets", "Choose a target")?;
    ensure(
        targets.len() <= 100,
        "targets",
        "At most 100 targets at once",
    )?;
    for t in targets {
        ensure(!t.id.is_empty(), "targets", "Enter a target")?;
        ensure(length(&t.id) <= 64, "targets", "Not a target")?;
        let port_ok = t.port.is_none_or(|p| (1..=65535).contains(&p));
        ensure(port_ok, "targets", "Port: 1–65535")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TG: &str =
        "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/web-1/7ed1b046da5d4594";

    fn new_action(kind: &str) -> NewAction {
        NewAction {
            kind: kind.into(),
            target_groups: vec![(TG.into(), 1.0)],
            protocol: "#{protocol}".into(),
            host: "#{host}".into(),
            port: "#{port}".into(),
            path: "/#{path}".into(),
            query: "#{query}".into(),
            status_code: "301".into(),
            content_type: "text/plain".into(),
            body: String::new(),
        }
    }

    fn balancer(kind: &str) -> NewLoadBalancer {
        NewLoadBalancer {
            name: "web".into(),
            kind: kind.into(),
            scheme: "internal".into(),
            subnet_ids: vec!["subnet-00000000000000001".into(); 2],
            security_group_ids: vec![],
            port: 80,
            action: new_action("forward"),
        }
    }

    fn check() -> NewHealthCheck {
        NewHealthCheck {
            protocol: "HTTP".into(),
            path: "/".into(),
            matcher: "200".into(),
            interval: 30,
            timeout: 5,
            healthy_threshold: 5,
            unhealthy_threshold: 2,
        }
    }

    fn field(result: Check) -> Option<&'static str> {
        result.err().map(|(field, _)| field)
    }

    fn fields(result: Result<(), Vec<Problem>>) -> Vec<&'static str> {
        let problems = result.err().unwrap_or_default();
        problems.into_iter().map(|(field, _)| field).collect()
    }

    #[test]
    fn checks_names() {
        for good in ["a", "web-1", &"a".repeat(32)] {
            assert_eq!(name(good), Ok(()));
        }
        for bad in ["", "a b", "-a", "a-", "a_b", "é", &"a".repeat(33)] {
            assert_eq!(field(name(bad)), Some("name"), "{bad}");
        }
    }

    #[test]
    fn checks_forwards() {
        assert_eq!(action(&new_action("forward")), Ok(()));
        let with = |groups: Vec<(&str, f64)>| NewAction {
            target_groups: groups.into_iter().map(|(a, w)| (a.into(), w)).collect(),
            ..new_action("forward")
        };
        let other = TG.replace("web-1", "web-2");
        assert_eq!(action(&with(vec![(TG, 0.0), (&other, 999.0)])), Ok(()));
        for bad in [
            vec![],
            vec![("x", 1.0)],
            vec![(TG, 1.0), (TG, 1.0)],
            vec![(TG, 1000.0)],
            vec![(TG, 0.5)],
            vec![(TG, -1.0)],
            vec![(TG, 0.0)],
            vec![(TG, 1.0); 6],
        ] {
            assert_eq!(field(action(&with(bad.clone()))), Some("action"), "{bad:?}");
        }
    }

    #[test]
    fn refuses_a_redirect_to_itself() {
        let itself = new_action("redirect");
        assert_eq!(field(action(&itself)), Some("action"));
        let query_only = NewAction {
            query: "a=1".into(),
            ..itself.clone()
        };
        assert_eq!(field(action(&query_only)), Some("action"));
        let https = NewAction {
            protocol: "HTTPS".into(),
            port: "443".into(),
            ..itself
        };
        assert_eq!(action(&https), Ok(()));
        for port in ["0", "65536", "x", "", "123456"] {
            let bad = NewAction {
                port: port.into(),
                ..https.clone()
            };
            assert_eq!(field(action(&bad)), Some("action"), "{port}");
        }
    }

    #[test]
    fn checks_fixed_responses() {
        let fixed = |code: &str, content: &str, body: usize| {
            action(&NewAction {
                status_code: code.into(),
                content_type: content.into(),
                body: "x".repeat(body),
                ..new_action("fixed-response")
            })
        };
        assert_eq!(fixed("404", "text/plain", 1024), Ok(()));
        for (code, content, body) in [
            ("301", "text/plain", 0),
            ("20", "text/plain", 0),
            ("2xx", "text/plain", 0),
            ("200", "x/y", 0),
            ("200", "text/plain", 1025),
        ] {
            assert_eq!(field(fixed(code, content, body)), Some("action"), "{code}");
        }
        assert_eq!(
            field(action(&new_action("authenticate-oidc"))),
            Some("action")
        );
    }

    #[test]
    fn checks_load_balancers() {
        assert_eq!(load_balancer(&balancer("application")), Ok(()));
        let one = |kind| NewLoadBalancer {
            subnet_ids: vec!["subnet-00000000000000001".into()],
            ..balancer(kind)
        };
        assert_eq!(load_balancer(&one("network")), Ok(()));
        assert_eq!(fields(load_balancer(&one("application"))), ["subnetIds"]);
        let grouped = NewLoadBalancer {
            security_group_ids: vec!["sg-00000000000000001".into()],
            ..balancer("network")
        };
        assert_eq!(fields(load_balancer(&grouped)), ["securityGroupIds"]);
        let fixed = NewLoadBalancer {
            action: NewAction {
                status_code: "200".into(),
                ..new_action("fixed-response")
            },
            ..balancer("network")
        };
        assert_eq!(fields(load_balancer(&fixed)), ["action"]);
        let internal = NewLoadBalancer {
            name: "internal-x".into(),
            ..balancer("application")
        };
        assert_eq!(fields(load_balancer(&internal)), ["name"]);
    }

    #[test]
    fn checks_health_checks() {
        assert_eq!(health_check(&check()), Ok(()));
        let m = |matcher: &str| NewHealthCheck {
            matcher: matcher.into(),
            ..check()
        };
        for good in ["200", "200-299", "200-299,301", "200,499"] {
            assert_eq!(health_check(&m(good)), Ok(()), "{good}");
        }
        for bad in [
            "",
            "20",
            "199",
            "500",
            "200-",
            "200--299",
            "200-299-300",
            "200,",
            "abc",
        ] {
            assert_eq!(fields(health_check(&m(bad))), ["matcher"], "{bad}");
        }
        let times = |interval, timeout| NewHealthCheck {
            interval,
            timeout,
            ..check()
        };
        assert_eq!(fields(health_check(&times(5, 5))), ["timeout"]);
        assert_eq!(fields(health_check(&times(4, 2))), ["interval"]);
        let path = |path: &str| NewHealthCheck {
            path: path.into(),
            ..check()
        };
        for bad in ["", "x", "/a b", "/é"] {
            assert_eq!(fields(health_check(&path(bad))), ["path"], "{bad}");
        }
        assert_eq!(field(check_protocol("HTTP", "TCP")), Some("checkProtocol"));
        assert_eq!(check_protocol("TCP", "TCP"), Ok(()));
    }

    #[test]
    fn names_every_wrong_field_once() {
        let empty = NewTargetGroup {
            name: String::new(),
            target_type: String::new(),
            protocol: String::new(),
            port: 0,
            vpc_id: String::new(),
            health_check: NewHealthCheck {
                protocol: String::new(),
                ..check()
            },
        };
        assert_eq!(
            fields(target_group(&empty)),
            [
                "name",
                "targetType",
                "protocol",
                "port",
                "vpcId",
                "checkProtocol"
            ]
        );
        // 4 is too short on its own: the timeout isn't also compared with it.
        let short = NewHealthCheck {
            interval: 4,
            ..check()
        };
        assert_eq!(fields(health_check(&short)), ["interval"]);
        let twice = NewLoadBalancer {
            subnet_ids: vec![],
            ..balancer("application")
        };
        assert_eq!(fields(load_balancer(&twice)), ["subnetIds"]);
    }

    #[test]
    fn sees_a_redirect_to_the_listeners_own_port() {
        let to = |protocol: &str, port: &str, path: &str| NewAction {
            protocol: protocol.into(),
            port: port.into(),
            path: path.into(),
            ..new_action("redirect")
        };
        assert!(redirects_to_itself(&to("HTTP", "81", "/#{path}"), 81));
        assert!(redirects_to_itself(
            &to("#{protocol}", "81", "/#{path}"),
            81
        ));
        assert!(redirects_to_itself(&to("HTTP", "#{port}", "/#{path}"), 81));
        assert!(!redirects_to_itself(&to("HTTP", "82", "/#{path}"), 81));
        assert!(!redirects_to_itself(&to("HTTPS", "81", "/#{path}"), 81));
        assert!(!redirects_to_itself(&to("HTTP", "81", "/new"), 81));
        assert!(!redirects_to_itself(&new_action("forward"), 81));
    }
}
