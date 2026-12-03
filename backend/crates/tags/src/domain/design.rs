//! What the architecture designer needs to know of a tagged resource to make it a component
//! (`GET /tags/design`), and the pure rule that reads a role's policies.

use percent_encoding::percent_decode_str;
use serde::Serialize;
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
    }
}
