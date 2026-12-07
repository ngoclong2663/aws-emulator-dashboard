//! What the architecture designer needs to know of a tagged resource to make it a component
//! (`GET /tags/design`), and the pure rule that reads a role's policies.

use percent_encoding::percent_decode_str;
use serde::{Serialize, Serializer};
use serde_json::Value;

use super::{DiagramLink, DiagramNode};

/// An IAM policy statement that allows: its actions and resources, as written.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AllowStatement {
    pub actions: Vec<String>,
    pub resources: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum DesignFact {
    Instance {
        instance_type: String,
        /// "running", "terminated"…: EC2 lists terminated instances for a while.
        state: String,
        public_ip: bool,
        volume_gb: Option<i64>,
        volume_type: Option<String>,
        /// The role of its instance profile.
        role: Option<String>,
        /// The Auto Scaling group that launched it (its aws:autoscaling:groupName tag).
        group: Option<String>,
    },
    Balancer {
        balancer_type: String,
        scheme: String,
        dns_name: String,
        /// Its listeners' ports, sorted.
        ports: Vec<i64>,
    },
    Targetgroup {
        target_type: String,
        port: Option<i64>,
        /// The lowest priority of the listener rules that forward to it; None when only a default
        /// action does (or nothing).
        priority: Option<i64>,
    },
    Database {
        engine: String,
        instance_class: String,
        storage_gb: i64,
        multi_az: bool,
        address: Option<String>,
    },
    Cache {
        engine: String,
        node_type: String,
        nodes: i64,
        address: Option<String>,
    },
    Bucket {
        versioning: bool,
    },
    Table {
        partition_key: String,
        sort_key: Option<String>,
        on_demand: bool,
        read: i64,
        write: i64,
    },
    Queue {
        fifo: bool,
        url: String,
        dead_letter_arn: Option<String>,
    },
    Function {
        runtime: Option<String>,
        memory_mb: i64,
        in_vpc: bool,
        role: Option<String>,
    },
    Rule {
        pattern: Option<String>,
    },
    Parameter {
        path: String,
        #[serde(rename = "type")]
        kind: String,
        /// None for a SecureString: its value isn't read.
        value: Option<String>,
    },
    Secret {
        name: String,
    },
    Role {
        statements: Vec<AllowStatement>,
    },
    /// From its launch template: type, root volume, the role of its instance profile.
    /// `cpu_target`: a target tracking policy on average CPU.
    Group {
        instance_type: String,
        volume_gb: Option<i64>,
        volume_type: Option<String>,
        min: i64,
        max: i64,
        desired: i64,
        #[serde(serialize_with = "js_number")]
        cpu_target: Option<f64>,
        role: Option<String>,
    },
    Topic {
        fifo: bool,
    },
    Nat,
    Cdn {
        price_class: String,
        domain_name: String,
    },
    /// Its alias A records, in Route 53's order.
    Dns {
        domain: String,
        records: Vec<DnsRecord>,
    },
    /// The $default stage's throttling.
    Api {
        endpoint: String,
        #[serde(serialize_with = "js_number")]
        throttle_rate: Option<f64>,
        throttle_burst: Option<i64>,
    },
    /// `throughput`: EFS's mode ("elastic", "bursting", "provisioned"). `lifecycle_days`: its
    /// move to Infrequent Access (AFTER_30_DAYS → 30); None without one.
    Efs {
        throughput: String,
        lifecycle_days: Option<i64>,
    },
    /// `mode`: "on-demand" or "provisioned". `shards`: the open shards of a provisioned stream;
    /// 0 when on-demand (AWS manages them).
    Stream {
        mode: String,
        shards: i64,
        retention_hours: i64,
    },
    Key {
        rotation: bool,
    },
}

/// A stream's mode as designs write it: "on-demand" or "provisioned".
pub fn stream_mode(mode: Option<&str>) -> String {
    if mode == Some("ON_DEMAND") {
        "on-demand"
    } else {
        "provisioned"
    }
    .to_owned()
}

/// The days of a move to Infrequent Access: AFTER_30_DAYS → 30, AFTER_1_DAY → 1; None for none.
pub fn lifecycle_days(transition: Option<&str>) -> Option<i64> {
    let rest = transition?.strip_prefix("AFTER_")?;
    let days = rest
        .strip_suffix("_DAYS")
        .or_else(|| rest.strip_suffix("_DAY"))?;
    if days.is_empty() || !days.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    days.parse().ok()
}

/// An alias A record: its name without the final dot, failover role, weight.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DnsRecord {
    pub name: String,
    pub failover: Option<String>,
    pub weight: Option<i64>,
}

/// A number as JavaScript writes it: 50, not 50.0.
fn js_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(n) if n.fract() == 0.0 && n.abs() < 9.0e15 => serializer.serialize_i64(*n as i64),
        Some(n) => serializer.serialize_f64(*n),
        None => serializer.serialize_none(),
    }
}

/// A node of the diagram with what the resource is.
#[derive(Debug, Clone, Serialize)]
pub struct DesignNode {
    #[serde(flatten)]
    pub node: DiagramNode,
    pub fact: Option<DesignFact>,
}

/// The tagged stack as the designer reads it. `region`: the stack's.
#[derive(Debug, Clone, Serialize)]
pub struct TagDesign {
    pub region: String,
    pub nodes: Vec<DesignNode>,
    pub links: Vec<DiagramLink>,
}

fn strings(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect(),
        _ => Vec::new(),
    }
}

/// The Allow statements of an IAM policy document (URL-encoded, as IAM returns it, or not), in
/// order. Action and Resource may be a string or a list; statements with neither, or that deny,
/// are left out.
pub fn allow_statements(raw: &str) -> Vec<AllowStatement> {
    let text = percent_decode_str(raw)
        .decode_utf8()
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw.to_owned());
    let Ok(doc) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    let list = match doc.get("Statement") {
        Some(Value::Array(items)) => items.clone(),
        Some(Value::Null) | None => Vec::new(),
        Some(other) => vec![other.clone()],
    };
    list.iter()
        .filter_map(|s| {
            let actions = strings(s.get("Action"));
            let resources = strings(s.get("Resource"));
            let allows = s.get("Effect").and_then(Value::as_str) == Some("Allow");
            (allows && !actions.is_empty() && !resources.is_empty())
                .then_some(AllowStatement { actions, resources })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_allow_statements_encoded_or_not() {
        let doc = r#"{"Version":"2012-10-17","Statement":[
            {"Effect":"Allow","Action":"sqs:SendMessage","Resource":"arn:q"},
            {"Effect":"Deny","Action":"*","Resource":"*"},
            {"Effect":"Allow","Action":["s3:GetObject","s3:PutObject"],"Resource":["arn:b/*"]},
            {"Effect":"Allow","NotAction":"iam:*","Resource":"*"}]}"#;
        let expected = vec![
            AllowStatement {
                actions: vec!["sqs:SendMessage".into()],
                resources: vec!["arn:q".into()],
            },
            AllowStatement {
                actions: vec!["s3:GetObject".into(), "s3:PutObject".into()],
                resources: vec!["arn:b/*".into()],
            },
        ];
        assert_eq!(allow_statements(doc), expected);
        let encoded: String = doc
            .chars()
            .map(|c| match c {
                '{' => "%7B".to_owned(),
                '"' => "%22".to_owned(),
                ':' => "%3A".to_owned(),
                _ => c.to_string(),
            })
            .collect();
        assert_eq!(allow_statements(&encoded), expected);
    }

    #[test]
    fn a_single_statement_object_and_bad_documents() {
        let one =
            r#"{"Statement":{"Effect":"Allow","Action":"events:PutEvents","Resource":"arn:bus"}}"#;
        assert_eq!(allow_statements(one).len(), 1);
        assert!(allow_statements("not json").is_empty());
        assert!(allow_statements(r#"{"Version":"2012-10-17"}"#).is_empty());
    }

    #[test]
    fn stream_modes_and_lifecycle_days() {
        assert_eq!(stream_mode(Some("ON_DEMAND")), "on-demand");
        assert_eq!(stream_mode(Some("PROVISIONED")), "provisioned");
        assert_eq!(stream_mode(None), "provisioned");
        assert_eq!(lifecycle_days(Some("AFTER_30_DAYS")), Some(30));
        assert_eq!(lifecycle_days(Some("AFTER_1_DAY")), Some(1));
        assert_eq!(lifecycle_days(Some("AFTER_365_DAYS")), Some(365));
        assert_eq!(lifecycle_days(Some("AFTER_1_ACCESS")), None);
        assert_eq!(lifecycle_days(Some("AFTER__DAYS")), None);
        assert_eq!(lifecycle_days(Some("AFTER_-1_DAYS")), None);
        assert_eq!(lifecycle_days(None), None);
    }

    #[test]
    fn facts_serialize_as_the_typescript_contract() {
        let fact = DesignFact::Parameter {
            path: "/a".into(),
            kind: "String".into(),
            value: None,
        };
        assert_eq!(
            serde_json::to_value(&fact).unwrap(),
            serde_json::json!({ "kind": "parameter", "path": "/a", "type": "String", "value": null })
        );
        let fact = DesignFact::Queue {
            fifo: true,
            url: "u".into(),
            dead_letter_arn: None,
        };
        assert_eq!(
            serde_json::to_value(&fact).unwrap(),
            serde_json::json!({ "kind": "queue", "fifo": true, "url": "u", "deadLetterArn": null })
        );
        assert_eq!(
            serde_json::to_string(&DesignFact::Nat).unwrap(),
            r#"{"kind":"nat"}"#
        );
        let fact = DesignFact::Api {
            endpoint: "https://a".into(),
            throttle_rate: Some(100.0),
            throttle_burst: Some(50),
        };
        assert_eq!(
            serde_json::to_string(&fact).unwrap(),
            r#"{"kind":"api","endpoint":"https://a","throttleRate":100,"throttleBurst":50}"#
        );
        let fact = DesignFact::Group {
            instance_type: "t3.micro".into(),
            volume_gb: Some(8),
            volume_type: Some("gp3".into()),
            min: 2,
            max: 4,
            desired: 2,
            cpu_target: Some(50.5),
            role: None,
        };
        assert_eq!(
            serde_json::to_value(&fact).unwrap(),
            serde_json::json!({ "kind": "group", "instanceType": "t3.micro", "volumeGb": 8, "volumeType": "gp3", "min": 2, "max": 4, "desired": 2, "cpuTarget": 50.5, "role": null })
        );
        let fact = DesignFact::Dns {
            domain: "edge.example".into(),
            records: vec![DnsRecord {
                name: "www.edge.example".into(),
                failover: Some("PRIMARY".into()),
                weight: None,
            }],
        };
        assert_eq!(
            serde_json::to_value(&fact).unwrap(),
            serde_json::json!({ "kind": "dns", "domain": "edge.example", "records": [{ "name": "www.edge.example", "failover": "PRIMARY", "weight": null }] })
        );
        let fact = DesignFact::Efs {
            throughput: "elastic".into(),
            lifecycle_days: None,
        };
        assert_eq!(
            serde_json::to_string(&fact).unwrap(),
            r#"{"kind":"efs","throughput":"elastic","lifecycleDays":null}"#
        );
        let fact = DesignFact::Stream {
            mode: "provisioned".into(),
            shards: 2,
            retention_hours: 200,
        };
        assert_eq!(
            serde_json::to_string(&fact).unwrap(),
            r#"{"kind":"stream","mode":"provisioned","shards":2,"retentionHours":200}"#
        );
        assert_eq!(
            serde_json::to_string(&DesignFact::Key { rotation: true }).unwrap(),
            r#"{"kind":"key","rotation":true}"#
        );
    }
}
