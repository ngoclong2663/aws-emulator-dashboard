//! The body of POST /cost/estimate, checked by hand as the Next.js API does
//! (`estimate-request.ts`), so both refuse the same bodies with the same messages.

use std::collections::HashSet;

use serde_json::{Map, Value, json};
use shared::error::AppError;

use crate::domain::cost::{CostFact, EstimateRequestItem};

pub const MAX_ITEMS: usize = 100;

#[derive(Clone, Copy)]
enum Field {
    Text,
    Bool,
    Int(f64),
}

/// Each fact kind's fields, as epic 16 reads them from the emulator.
fn fields_of(kind: &str) -> Option<&'static [(&'static str, Field)]> {
    use Field::{Bool, Int, Text};
    Some(match kind {
        "instance" => &[
            ("instanceType", Text),
            ("platform", Text),
            ("tenancy", Text),
            ("running", Bool),
            ("publicIp", Bool),
        ],
        "volume" => &[("sizeGb", Int(1_000_000.0)), ("volumeType", Text)],
        "balancer" => &[("balancerType", Text), ("publicZones", Int(64.0))],
        "nat" | "address" | "serverless-cache" | "bus" | "secret" | "dns" | "api" => &[],
        "database" => &[
            ("instanceClass", Text),
            ("engine", Text),
            ("multiAz", Bool),
            ("storageGb", Int(1_000_000.0)),
            ("storageType", Text),
        ],
        "cache" => &[("nodeType", Text), ("engine", Text), ("nodes", Int(1000.0))],
        "bucket" => &[("bytes", Int(1e15))],
        "table" => &[
            ("bytes", Int(1e15)),
            ("onDemand", Bool),
            ("read", Int(1_000_000.0)),
            ("write", Int(1_000_000.0)),
        ],
        "function" => &[("arm", Bool), ("memoryMb", Int(10240.0))],
        "queue" => &[("fifo", Bool)],
        "parameter" => &[("advanced", Bool)],
        "topic" => &[("fifo", Bool)],
        "cdn" => &[("priceClass", Text)],
        "efs" => &[("throughput", Text), ("infrequentAccess", Bool)],
        "stream" => &[
            ("mode", Text),
            ("shards", Int(100_000.0)),
            ("retentionHours", Int(8760.0)),
        ],
        "key" => &[("rotation", Bool)],
        _ => return None,
    })
}

fn is_region(s: &str) -> bool {
    // ^[a-z]{2}(-[a-z]+)+-[0-9]{1,2}$
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() >= 3
        && parts[0].len() == 2
        && parts[0].bytes().all(|b| b.is_ascii_lowercase())
        && parts[1..parts.len() - 1]
            .iter()
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_lowercase()))
        && matches!(parts[parts.len() - 1].len(), 1 | 2)
        && parts[parts.len() - 1].bytes().all(|b| b.is_ascii_digit())
}

fn is_name_part(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn is_text(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'.' | b'_' | b'-'))
}

/// A whole number from 0 to `max`, as JSON numbers go (5.0 is 5).
fn whole(v: &Value, max: f64) -> Option<i64> {
    let n = v.as_f64()?;
    (n.fract() == 0.0 && (0.0..=max).contains(&n)).then_some(n as i64)
}

fn fact_of(raw: Option<&Value>, n: usize) -> Result<Option<CostFact>, String> {
    let raw = match raw {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::Object(o)) => o,
        Some(_) => return Err(format!("Resource {n}: fact must be an object or null")),
    };
    let kind = raw.get("kind").and_then(Value::as_str).unwrap_or_default();
    let fields = fields_of(kind)
        .ok_or_else(|| format!("Resource {n}: fact.kind isn't a kind the console prices"))?;
    let mut text = std::collections::HashMap::new();
    let mut flag = std::collections::HashMap::new();
    let mut int = std::collections::HashMap::new();
    for (name, field) in fields {
        let v = raw.get(*name).unwrap_or(&Value::Null);
        match field {
            Field::Text => match v.as_str().filter(|s| is_text(s)) {
                Some(s) => {
                    text.insert(*name, s.to_owned());
                }
                None => {
                    return Err(format!(
                        "Resource {n}: fact.{name} must be 1 to 64 letters, digits, spaces or . _ -"
                    ));
                }
            },
            Field::Bool => match v.as_bool() {
                Some(b) => {
                    flag.insert(*name, b);
                }
                None => return Err(format!("Resource {n}: fact.{name} must be true or false")),
            },
            Field::Int(max) => match whole(v, *max) {
                Some(i) => {
                    int.insert(*name, i);
                }
                None => {
                    return Err(format!(
                        "Resource {n}: fact.{name} must be a whole number from 0 to {max}"
                    ));
                }
            },
        }
    }
    let t = |k: &str| text.get(k).cloned().unwrap_or_default();
    let b = |k: &str| flag.get(k).copied().unwrap_or_default();
    let i = |k: &str| int.get(k).copied().unwrap_or_default();
    Ok(Some(match kind {
        "instance" => CostFact::Instance {
            instance_type: t("instanceType"),
            platform: t("platform"),
            tenancy: t("tenancy"),
            running: b("running"),
            public_ip: b("publicIp"),
        },
        "volume" => CostFact::Volume {
            size_gb: i("sizeGb"),
            volume_type: t("volumeType"),
        },
        "balancer" => CostFact::Balancer {
            balancer_type: t("balancerType"),
            public_zones: i("publicZones"),
        },
        "nat" => CostFact::Nat,
        "address" => CostFact::Address,
        "database" => CostFact::Database {
            instance_class: t("instanceClass"),
            engine: t("engine"),
            multi_az: b("multiAz"),
            storage_gb: i("storageGb"),
            storage_type: t("storageType"),
        },
        "cache" => CostFact::Cache {
            node_type: t("nodeType"),
            engine: t("engine"),
            nodes: i("nodes"),
        },
        "serverless-cache" => CostFact::ServerlessCache,
        "bucket" => CostFact::Bucket { bytes: i("bytes") },
        "table" => CostFact::Table {
            bytes: i("bytes"),
            on_demand: b("onDemand"),
            read: i("read"),
            write: i("write"),
        },
        "function" => CostFact::Function {
            arm: b("arm"),
            memory_mb: i("memoryMb"),
        },
        "queue" => CostFact::Queue { fifo: b("fifo") },
        "bus" => CostFact::Bus,
        "secret" => CostFact::Secret,
        "topic" => CostFact::Topic { fifo: b("fifo") },
        "cdn" => CostFact::Cdn {
            price_class: t("priceClass"),
        },
        "dns" => CostFact::Dns,
        "api" => CostFact::Api,
        "efs" => CostFact::Efs {
            throughput: t("throughput"),
            infrequent_access: b("infrequentAccess"),
        },
        "stream" => CostFact::Stream {
            mode: t("mode"),
            shards: i("shards"),
            retention_hours: i("retentionHours"),
        },
        "key" => CostFact::Key {
            rotation: b("rotation"),
        },
        _ => CostFact::Parameter {
            advanced: b("advanced"),
        },
    }))
}

/// The first thing wrong with the items, or the items.
fn items_of(raw: Option<&Value>) -> Result<Vec<EstimateRequestItem>, String> {
    let Some(Value::Array(raw)) = raw else {
        return Err("Send the resources as a list".into());
    };
    if raw.is_empty() {
        return Err("Send at least one resource".into());
    }
    if raw.len() > MAX_ITEMS {
        return Err(format!("At most {MAX_ITEMS} resources"));
    }
    let mut items = Vec::with_capacity(raw.len());
    let mut ids = HashSet::new();
    for (i, item) in raw.iter().enumerate() {
        let n = i + 1;
        let Value::Object(item) = item else {
            return Err(format!("Resource {n} must be an object"));
        };
        let text = |k: &str| item.get(k).and_then(Value::as_str);
        let id = text("id")
            .filter(|s| (1..=128).contains(&s.chars().count()))
            .ok_or_else(|| format!("Resource {n}: id must be 1 to 128 characters"))?;
        if !ids.insert(id) {
            return Err(format!("Resource {n}: id {id} is used twice"));
        }
        let name = text("name")
            .filter(|s| (1..=256).contains(&s.chars().count()))
            .ok_or_else(|| format!("Resource {n}: name must be 1 to 256 characters"))?;
        let service = text("service").filter(|s| is_name_part(s)).ok_or_else(|| {
            format!("Resource {n}: service must be 1 to 64 lowercase letters, digits or dashes")
        })?;
        let kind = text("type").filter(|s| is_name_part(s)).ok_or_else(|| {
            format!("Resource {n}: type must be 1 to 64 lowercase letters, digits or dashes")
        })?;
        let fact = fact_of(item.get("fact"), n)?;
        items.push(EstimateRequestItem {
            id: id.to_owned(),
            name: name.to_owned(),
            service: service.to_owned(),
            kind: kind.to_owned(),
            fact,
        });
    }
    Ok(items)
}

pub fn parse(body: &Value) -> Result<(String, Vec<EstimateRequestItem>), AppError> {
    let Value::Object(body) = body else {
        return Err(AppError::form("Send a JSON object with region and items"));
    };
    let mut fields = Map::new();
    let mut first: Option<String> = None;
    let region = body
        .get("region")
        .and_then(Value::as_str)
        .filter(|r| is_region(r));
    if region.is_none() {
        let message = "Choose an AWS region, such as us-east-1".to_owned();
        first.get_or_insert(message.clone());
        fields.insert("region".into(), json!([message]));
    }
    let items = items_of(body.get("items"));
    if let Err(message) = &items {
        first.get_or_insert(message.clone());
        fields.insert("items".into(), json!([message]));
    }
    match (region, items) {
        (Some(region), Ok(items)) => Ok((region.to_owned(), items)),
        _ => Err(
            AppError::bad_request("VALIDATION_FAILED", first.unwrap_or_default())
                .with_details(json!({ "fields": fields })),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regions() {
        for ok in [
            "us-east-1",
            "ap-southeast-2",
            "us-gov-west-1",
            "eu-central-10",
        ] {
            assert!(is_region(ok), "{ok}");
        }
        for bad in [
            "",
            "us-east",
            "US-east-1",
            "us-east-123",
            "u-east-1",
            "us--1",
            "us-east-x",
        ] {
            assert!(!is_region(bad), "{bad}");
        }
    }

    #[test]
    fn bodies() {
        let ok = json!({ "region": "us-east-1", "items": [
            { "id": "web", "name": "shop-web", "service": "ec2", "type": "instance",
              "fact": { "kind": "instance", "instanceType": "t3.micro", "platform": "Linux", "tenancy": "Shared", "running": true, "publicIp": true, "extra": 1 } },
            { "id": "vol", "name": "shop-web", "service": "ec2", "type": "volume", "fact": { "kind": "volume", "sizeGb": 8.0, "volumeType": "gp3" } },
            { "id": "vpc", "name": "shop-vpc", "service": "ec2", "type": "vpc" },
        ]});
        let (region, items) = parse(&ok).expect("valid");
        assert_eq!(region, "us-east-1");
        assert_eq!(items.len(), 3);
        assert_eq!(
            items[1].fact,
            Some(CostFact::Volume {
                size_gb: 8,
                volume_type: "gp3".into()
            })
        );
        assert_eq!(items[2].fact, None);

        let message = |body: Value| parse(&body).unwrap_err().message;
        assert_eq!(
            message(json!([])),
            "Send a JSON object with region and items"
        );
        assert_eq!(
            message(json!({ "items": [] })),
            "Choose an AWS region, such as us-east-1"
        );
        assert_eq!(
            message(json!({ "region": "us-east-1", "items": [] })),
            "Send at least one resource"
        );
        let one = |fact: Value| json!({ "region": "us-east-1", "items": [{ "id": "a", "name": "a", "service": "ec2", "type": "volume", "fact": fact }] });
        assert_eq!(
            message(one(json!({ "kind": "nope" }))),
            "Resource 1: fact.kind isn't a kind the console prices"
        );
        assert_eq!(
            message(one(
                json!({ "kind": "volume", "sizeGb": 1.5, "volumeType": "gp3" })
            )),
            "Resource 1: fact.sizeGb must be a whole number from 0 to 1000000"
        );
        assert_eq!(
            message(one(json!({ "kind": "topic", "fifo": "no" }))),
            "Resource 1: fact.fifo must be true or false"
        );
        assert_eq!(
            message(one(json!({ "kind": "cdn", "priceClass": "" }))),
            "Resource 1: fact.priceClass must be 1 to 64 letters, digits, spaces or . _ -"
        );
        let new_kinds = json!({ "region": "us-east-1", "items": [
            { "id": "t", "name": "t", "service": "sns", "type": "topic", "fact": { "kind": "topic", "fifo": false } },
            { "id": "c", "name": "c", "service": "cloudfront", "type": "distribution", "fact": { "kind": "cdn", "priceClass": "PriceClass_100" } },
            { "id": "d", "name": "d", "service": "route53", "type": "hostedzone", "fact": { "kind": "dns" } },
            { "id": "a", "name": "a", "service": "apigateway", "type": "api", "fact": { "kind": "api" } },
        ]});
        let (_, items) = parse(&new_kinds).expect("valid");
        assert_eq!(items[0].fact, Some(CostFact::Topic { fifo: false }));
        assert_eq!(
            items[1].fact,
            Some(CostFact::Cdn {
                price_class: "PriceClass_100".into()
            })
        );
        assert_eq!(items[2].fact, Some(CostFact::Dns));
        assert_eq!(items[3].fact, Some(CostFact::Api));
        assert_eq!(
            message(one(
                json!({ "kind": "volume", "sizeGb": 1, "volumeType": "gp3!" })
            )),
            "Resource 1: fact.volumeType must be 1 to 64 letters, digits, spaces or . _ -"
        );
        let m5 = json!({ "region": "us-east-1", "items": [
            { "id": "f", "name": "f", "service": "elasticfilesystem", "type": "file-system", "fact": { "kind": "efs", "throughput": "elastic", "infrequentAccess": true } },
            { "id": "s", "name": "s", "service": "kinesis", "type": "stream", "fact": { "kind": "stream", "mode": "provisioned", "shards": 2, "retentionHours": 200 } },
            { "id": "k", "name": "k", "service": "kms", "type": "key", "fact": { "kind": "key", "rotation": false } },
        ]});
        let (_, items) = parse(&m5).expect("valid");
        assert_eq!(
            items[0].fact,
            Some(CostFact::Efs {
                throughput: "elastic".into(),
                infrequent_access: true
            })
        );
        assert_eq!(
            items[1].fact,
            Some(CostFact::Stream {
                mode: "provisioned".into(),
                shards: 2,
                retention_hours: 200
            })
        );
        assert_eq!(items[2].fact, Some(CostFact::Key { rotation: false }));
        assert_eq!(
            message(one(
                json!({ "kind": "stream", "mode": "on-demand", "shards": 100001, "retentionHours": 24 })
            )),
            "Resource 1: fact.shards must be a whole number from 0 to 100000"
        );
        assert_eq!(
            message(one(
                json!({ "kind": "stream", "mode": "on-demand", "shards": 1, "retentionHours": 8761 })
            )),
            "Resource 1: fact.retentionHours must be a whole number from 0 to 8760"
        );
        assert_eq!(
            message(one(json!({ "kind": "key", "rotation": "yes" }))),
            "Resource 1: fact.rotation must be true or false"
        );
        assert_eq!(
            message(one(json!({ "kind": "efs", "throughput": "elastic" }))),
            "Resource 1: fact.infrequentAccess must be true or false"
        );
    }
}
