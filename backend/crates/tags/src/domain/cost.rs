//! Pure rules of the cost estimate, as in the Next.js API (`cost-rules.ts`): what each resource is
//! charged for, which AWS price that is, and the money. Every filter was checked against AWS's own
//! price files (us-east-1, 2026-11-25): each finds exactly one product. Amounts are integers, so
//! both APIs give the same cents.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::Value;

use super::model::{
    CostEstimate, CostItem, CostLine, CostProblem, CostRate, EstimateItem, TagCost, TaggedResource,
};

/// AWS's calculator counts a month as 730 hours.
pub const HOURS_PER_MONTH: i64 = 730;

/// What a resource is, as far as its price goes: read from the emulator.
#[derive(Debug, Clone, PartialEq)]
pub enum CostFact {
    Instance {
        instance_type: String,
        platform: String,
        tenancy: String,
        running: bool,
        public_ip: bool,
    },
    Volume {
        size_gb: i64,
        volume_type: String,
    },
    Balancer {
        balancer_type: String,
        public_zones: i64,
    },
    Nat,
    Address,
    Database {
        instance_class: String,
        engine: String,
        multi_az: bool,
        storage_gb: i64,
        storage_type: String,
    },
    Cache {
        node_type: String,
        engine: String,
        nodes: i64,
    },
    ServerlessCache,
    Bucket {
        bytes: i64,
    },
    Table {
        bytes: i64,
        on_demand: bool,
        read: i64,
        write: i64,
    },
    Function {
        arm: bool,
        memory_mb: i64,
    },
    Queue {
        fifo: bool,
    },
    Bus,
    Secret,
    Parameter {
        advanced: bool,
    },
    Topic {
        fifo: bool,
    },
    Cdn {
        price_class: String,
    },
    Dns,
    Api,
    /// `infrequent_access`: a lifecycle policy moves files to Infrequent Access.
    Efs {
        throughput: String,
        infrequent_access: bool,
    },
    Stream {
        mode: String,
        shards: i64,
        retention_hours: i64,
    },
    Key {
        rotation: bool,
    },
}

/// A GetProducts query: TERM_MATCH filters, then the product whose usage type (without its region
/// prefix) starts with `usage`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PriceKey {
    pub service: String,
    pub filters: Vec<(String, String)>,
    pub usage: Option<String>,
}

impl PriceKey {
    pub fn id(&self) -> String {
        let mut parts = vec![self.service.clone()];
        parts.extend(self.filters.iter().map(|(f, v)| format!("{f}={v}")));
        parts.push(self.usage.clone().unwrap_or_default());
        parts.join("|")
    }
}

/// One price tier: from `begin` up to `end` (None: no end) units, in dollars per unit.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Tier {
    pub begin: String,
    pub end: Option<String>,
    pub price: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Price {
    pub tiers: Vec<Tier>,
}

#[derive(Debug, Clone, PartialEq)]
struct PlannedLine {
    label: String,
    quantity: i128,
    unit: String,
    key: PriceKey,
}

#[derive(Debug, Clone, PartialEq)]
struct PlannedRate {
    label: String,
    unit: String,
    key: PriceKey,
}

/// A resource's monthly charges and per-use prices, before prices.
#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    charge: &'static str,
    lines: Vec<PlannedLine>,
    per_use: Vec<PlannedRate>,
    note: Option<&'static str>,
}

// --- Problems: the same words in both APIs. ---

pub fn problem(code: &str) -> CostProblem {
    let message = match code {
        "NO_CREDENTIALS" => {
            "No AWS credentials were found. Prices come from AWS's Price List API with your own credentials: set AWS_PROFILE (or run aws sso login), then restart the console's API."
        }
        "NO_PRICES" => {
            "No AWS credentials were found, and there are no saved prices for this region. Run make prices to save AWS's public prices (no credentials needed), or set AWS_PROFILE (or run aws sso login), then restart the console's API."
        }
        "ACCESS_DENIED" => {
            "AWS refused your credentials for the Price List API. They need pricing:GetProducts."
        }
        _ => "AWS's Price List API couldn't be reached.",
    };
    let code = match code {
        "NO_CREDENTIALS" | "NO_PRICES" | "ACCESS_DENIED" => code,
        _ => "PRICE_LIST_FAILED",
    };
    CostProblem {
        code: code.to_owned(),
        message: message.to_owned(),
    }
}

/// AWS error codes that mean "these credentials may not call the Price List API".
pub const REFUSED: [&str; 6] = [
    "AccessDeniedException",
    "UnrecognizedClientException",
    "InvalidSignatureException",
    "ExpiredTokenException",
    "InvalidClientTokenId",
    "SignatureDoesNotMatch",
];

// --- Money: quantities in millionths, prices in 10^-10 dollars, amounts in 10^-16 dollars. ---

const MICRO: i128 = 1_000_000;
const CENT: i128 = 100_000_000_000_000;
const GB: i128 = 1 << 30;

/// "0.0104" → 104000000 at 10 digits. Digits past `digits` are dropped.
fn to_scaled(decimal: &str, digits: usize) -> i128 {
    let (whole, fraction) = decimal
        .trim()
        .split_once('.')
        .unwrap_or((decimal.trim(), ""));
    let whole = if whole.is_empty() { "0" } else { whole };
    let mut fraction: String = fraction.chars().take(digits).collect();
    while fraction.len() < digits {
        fraction.push('0');
    }
    format!("{whole}{fraction}").parse().unwrap_or(0)
}

/// 7300000 at 6 digits → "7.3": no trailing zeros.
fn from_scaled(value: i128, digits: usize) -> String {
    let text = format!("{value:0>width$}", width = digits + 1);
    let (whole, fraction) = text.split_at(text.len() - digits);
    let fraction = fraction.trim_end_matches('0');
    if fraction.is_empty() {
        whole.to_owned()
    } else {
        format!("{whole}.{fraction}")
    }
}

fn micro(n: i64) -> i128 {
    i128::from(n) * MICRO
}

/// Bytes as GB (2^30 bytes), to the millionth, rounded half up.
fn gb_of(bytes: i64) -> i128 {
    (i128::from(bytes) * MICRO + GB / 2) / GB
}

pub fn format_cents(cents: i128) -> String {
    format!("{}.{:02}", cents / 100, cents % 100)
}

/// AWS's price as it reads, without trailing zeros: "0.0104000000" → "0.0104".
pub fn plain_price(price: &str) -> String {
    from_scaled(to_scaled(price, 10), 10)
}

fn tier_begin(t: &Tier) -> i128 {
    to_scaled(&t.begin, 6)
}

fn tier_end(t: &Tier) -> Option<i128> {
    t.end.as_deref().map(|e| to_scaled(e, 6))
}

/// The tiered cost of `quantity` (millionths), in cents rounded half up.
pub fn cents_of(quantity: i128, price: &Price) -> i128 {
    let mut total = 0;
    for tier in &price.tiers {
        let begin = tier_begin(tier);
        let top = match tier_end(tier) {
            Some(end) if quantity >= end => end,
            _ => quantity,
        };
        if top > begin {
            total += (top - begin) * to_scaled(&tier.price, 10);
        }
    }
    (total + CENT / 2) / CENT
}

/// The price of the tier `quantity` reaches (the first when it is 0).
pub fn marginal_price(quantity: i128, price: &Price) -> Option<String> {
    price
        .tiers
        .iter()
        .rfind(|t| tier_begin(t) < quantity)
        .or_else(|| price.tiers.first())
        .map(|t| plain_price(&t.price))
}

// --- Choosing AWS's product. ---

/// "USE1-PublicIPv4:InUseAddress" → "PublicIPv4:InUseAddress". Only region prefixes: "TS-" or
/// "Outposts-" stay.
pub fn without_region(usage_type: &str) -> &str {
    if let Some(rest) = usage_type.strip_prefix("EU-") {
        return rest;
    }
    if let Some((prefix, rest)) = usage_type.split_once('-') {
        let bytes = prefix.as_bytes();
        let letters = bytes.len().saturating_sub(1);
        if (2..=4).contains(&letters)
            && bytes[..letters].iter().all(u8::is_ascii_uppercase)
            && bytes[letters].is_ascii_digit()
        {
            return rest;
        }
    }
    usage_type
}

fn text<'a>(v: &'a Value, path: &[&str]) -> Option<&'a str> {
    path.iter().try_fold(v, |v, k| v.get(k))?.as_str()
}

/// From GetProducts' answer (one JSON text per product): the on-demand tiers of the first product
/// (by SKU) with this usage.
pub fn choose_price(price_list: &[String], usage: Option<&str>) -> Option<Price> {
    let mut products: Vec<Value> = price_list
        .iter()
        .filter_map(|t| serde_json::from_str::<Value>(t).ok())
        .filter(|p| {
            usage.is_none_or(|u| {
                without_region(text(p, &["product", "attributes", "usagetype"]).unwrap_or(""))
                    .starts_with(u)
            })
        })
        .collect();
    products.sort_by(|a, b| {
        let sku = |p: &Value| text(p, &["product", "sku"]).unwrap_or("").to_owned();
        sku(a).cmp(&sku(b))
    });
    for p in &products {
        let Some(terms) = p.pointer("/terms/OnDemand").and_then(Value::as_object) else {
            continue;
        };
        let Some(term) = terms.keys().min() else {
            continue;
        };
        let dimensions = terms[term]
            .get("priceDimensions")
            .and_then(Value::as_object);
        let mut tiers: Vec<Tier> = dimensions
            .into_iter()
            .flat_map(|d| d.values())
            .filter_map(|d| {
                let price = text(d, &["pricePerUnit", "USD"])?;
                let end = text(d, &["endRange"]).filter(|e| !e.is_empty() && *e != "Inf");
                Some(Tier {
                    begin: text(d, &["beginRange"]).unwrap_or("0").to_owned(),
                    end: end.map(str::to_owned),
                    price: price.to_owned(),
                })
            })
            .collect();
        tiers.sort_by_key(tier_begin);
        if !tiers.is_empty() {
            return Some(Price { tiers });
        }
    }
    None
}

// --- Saved prices (prices/<region>.json, written by scripts/prices.py from AWS's public price files). ---

/// One product of a saved price file: only the attributes the price keys filter on.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct SavedProduct {
    pub sku: String,
    pub usage: String,
    pub attrs: HashMap<String, String>,
    pub tiers: Vec<Tier>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPrices {
    pub version: u32,
    pub region: String,
    /// The day the file was made ("2026-12-04").
    pub saved_on: String,
    /// Not stored per product: true of every product in the file (its region, "AWS Region").
    pub implied: HashMap<String, String>,
    pub products: HashMap<String, Vec<SavedProduct>>,
}

/// The price GetProducts would give for this key, from a saved file: the products every filter
/// matches, then, as [`choose_price`], the first by SKU whose usage type starts with `usage`.
pub fn saved_price(saved: &SavedPrices, key: &PriceKey) -> Option<Price> {
    let mut matches: Vec<&SavedProduct> = saved
        .products
        .get(&key.service)
        .into_iter()
        .flatten()
        .filter(|p| {
            key.filters
                .iter()
                .all(|(field, value)| match saved.implied.get(field) {
                    Some(implied) => implied == value,
                    None => p.attrs.get(field) == Some(value),
                })
                && key
                    .usage
                    .as_deref()
                    .is_none_or(|u| without_region(&p.usage).starts_with(u))
        })
        .collect();
    matches.sort_by(|a, b| a.sku.cmp(&b.sku));
    matches
        .into_iter()
        .find(|p| !p.tiers.is_empty())
        .map(|p| Price {
            tiers: p.tiers.clone(),
        })
}

/// Where the prices came from: `aws` (the Price List API) or `saved` (a saved file, of `saved_on`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PriceOrigin {
    pub source: &'static str,
    pub saved_on: Option<String>,
}

impl PriceOrigin {
    pub fn live() -> Self {
        Self {
            source: "aws",
            saved_on: None,
        }
    }
}

// --- What each resource is charged for. ---

/// Kinds with no charge of their own. IAM is free too.
const FREE: [&str; 19] = [
    "ec2:vpc",
    "ec2:subnet",
    "ec2:security-group",
    "ec2:security-group-rule",
    "ec2:route-table",
    "ec2:internet-gateway",
    "ec2:network-acl",
    "ec2:network-interface",
    "ec2:dhcp-options",
    "ec2:key-pair",
    "elasticloadbalancing:listener",
    "elasticloadbalancing:listener-rule",
    "elasticloadbalancing:targetgroup",
    "lambda:event-source-mapping",
    "events:rule",
    "rds:subgrp",
    "elasticache:subnetgroup",
    "ec2:launch-template",
    "autoscaling:auto-scaling-group",
];

pub const NOTE_STOPPED: &str = "Stopped: no instance hours. Its volumes and addresses still count.";
pub const NOTE_HOST: &str = "Instances on a dedicated host aren't priced.";
pub const NOTE_ENGINE: &str = "Only PostgreSQL, MySQL and MariaDB instances are priced.";
pub const NOTE_CLUSTER: &str = "Aurora clusters aren't priced yet.";
pub const NOTE_SERVERLESS: &str =
    "Serverless caches are paid per use (ECPUs, GB-hours) and aren't priced yet.";
pub const NOTE_BUCKET: &str = "Every object counted as S3 Standard.";
pub const NOTE_ADVANCED: &str = "Advanced parameters cost extra and aren't priced.";
pub const NOTE_UNKNOWN: &str = "The console doesn't price this kind of resource.";
pub const NOTE_FIFO_TOPIC: &str =
    "FIFO topics are paid per publish and per GB of payload, which aren't priced yet.";
pub const NOTE_TOPIC: &str = "Deliveries to SQS queues and Lambda functions cost nothing more.";
pub const NOTE_CDN: &str = "CloudFront is paid per GB out and per request at each edge location, which AWS's regional price files don't hold: not priced.";
pub const NOTE_ZONE: &str =
    "The hosted zone's monthly charge is in AWS's global price file, not the region's: not added.";
pub const NOTE_ROTATION: &str = "Rotation: the first and the second rotation (a year apart) each add $1 a month; later ones cost nothing. Not added.";
pub const NOTE_EFS_PROVISIONED: &str =
    "Provisioned throughput is paid per MB/s-month, which isn't priced.";

fn engine_name(engine: &str) -> Option<&'static str> {
    match engine {
        "postgres" => Some("PostgreSQL"),
        "mysql" => Some("MySQL"),
        "mariadb" => Some("MariaDB"),
        _ => None,
    }
}

fn cache_engine_name(engine: &str) -> String {
    match engine {
        "valkey" => "Valkey",
        "redis" => "Redis",
        "memcached" => "Memcached",
        other => other,
    }
    .to_owned()
}

fn rds_storage(kind: &str) -> String {
    match kind {
        "gp2" => "General Purpose",
        "gp3" => "General Purpose-GP3",
        "io1" => "Provisioned IOPS",
        "io2" => "Provisioned IOPS-IO2",
        "standard" => "Magnetic",
        other => other,
    }
    .to_owned()
}

fn balancer(kind: &str) -> (&'static str, &'static str) {
    match kind {
        "network" => ("Load Balancer-Network", "Network load balancer"),
        "gateway" => ("Load Balancer-Gateway", "Gateway load balancer"),
        _ => ("Load Balancer-Application", "Application load balancer"),
    }
}

fn hours(n: i64) -> i128 {
    micro(n * HOURS_PER_MONTH)
}

fn plan(lines: Vec<PlannedLine>, per_use: Vec<PlannedRate>, note: Option<&'static str>) -> Plan {
    let charge = if !lines.is_empty() {
        "fixed"
    } else if !per_use.is_empty() {
        "use"
    } else {
        "free"
    };
    Plan {
        charge,
        lines,
        per_use,
        note,
    }
}

fn free() -> Plan {
    plan(Vec::new(), Vec::new(), None)
}

fn unpriced(note: &'static str) -> Plan {
    Plan {
        charge: "unpriced",
        lines: Vec::new(),
        per_use: Vec::new(),
        note: Some(note),
    }
}

/// Builds price keys and lines for one region.
struct At<'a> {
    region: &'a str,
}

impl At<'_> {
    fn key(&self, service: &str, filters: &[(&str, &str)], usage: Option<&str>) -> PriceKey {
        let mut all = vec![
            ("regionCode".to_owned(), self.region.to_owned()),
            ("locationType".to_owned(), "AWS Region".to_owned()),
        ];
        all.extend(
            filters
                .iter()
                .map(|(f, v)| ((*f).to_owned(), (*v).to_owned())),
        );
        PriceKey {
            service: service.to_owned(),
            filters: all,
            usage: usage.map(str::to_owned),
        }
    }

    fn line(&self, label: String, quantity: i128, unit: &str, key: PriceKey) -> PlannedLine {
        PlannedLine {
            label,
            quantity,
            unit: unit.to_owned(),
            key,
        }
    }

    fn rate(&self, label: &str, unit: &str, key: PriceKey) -> PlannedRate {
        PlannedRate {
            label: label.to_owned(),
            unit: unit.to_owned(),
            key,
        }
    }

    fn ipv4(&self, label: String, count: i64) -> PlannedLine {
        let key = self.key(
            "AmazonVPC",
            &[("group", "VPCPublicIPv4Address")],
            Some("PublicIPv4:InUseAddress"),
        );
        self.line(label, hours(count), "hours", key)
    }
}

/// The monthly charges and per-use prices of one resource, before prices.
pub fn plan_of(service: &str, kind: &str, fact: Option<&CostFact>, region: &str) -> Plan {
    let at = At { region };
    if service == "iam" {
        return free();
    }
    let Some(fact) = fact else {
        if FREE.contains(&format!("{service}:{kind}").as_str()) {
            return free();
        }
        if service == "rds" && kind == "cluster" {
            return unpriced(NOTE_CLUSTER);
        }
        return unpriced(NOTE_UNKNOWN);
    };
    match fact {
        CostFact::Instance {
            instance_type,
            platform,
            tenancy,
            running,
            public_ip,
        } => {
            if tenancy == "Host" {
                return unpriced(NOTE_HOST);
            }
            let address: Vec<PlannedLine> = if *public_ip {
                vec![at.ipv4("Public IPv4 address".to_owned(), 1)]
            } else {
                Vec::new()
            };
            if !running {
                return plan(address, Vec::new(), Some(NOTE_STOPPED));
            }
            let usage = if tenancy == "Dedicated" {
                "DedicatedUsage:"
            } else {
                "BoxUsage:"
            };
            let key = at.key(
                "AmazonEC2",
                &[
                    ("instanceType", instance_type),
                    ("operatingSystem", platform),
                    ("tenancy", tenancy),
                    ("preInstalledSw", "NA"),
                    ("capacitystatus", "Used"),
                    ("licenseModel", "No License required"),
                ],
                Some(usage),
            );
            let mut lines = vec![at.line(
                format!("{instance_type}, {platform}"),
                hours(1),
                "hours",
                key,
            )];
            lines.extend(address);
            plan(lines, Vec::new(), None)
        }
        CostFact::Volume {
            size_gb,
            volume_type,
        } => {
            let key = at.key(
                "AmazonEC2",
                &[("productFamily", "Storage"), ("volumeApiName", volume_type)],
                Some("EBS:VolumeUsage"),
            );
            plan(
                vec![at.line(
                    format!("{size_gb} GB {volume_type}"),
                    micro(*size_gb),
                    "GB-months",
                    key,
                )],
                Vec::new(),
                None,
            )
        }
        CostFact::Balancer {
            balancer_type,
            public_zones,
        } => {
            let (family, label) = balancer(balancer_type);
            let mut lines = vec![at.line(
                label.to_owned(),
                hours(1),
                "hours",
                at.key(
                    "AWSELB",
                    &[("productFamily", family)],
                    Some("LoadBalancerUsage"),
                ),
            )];
            if *public_zones > 0 {
                lines.push(at.ipv4(
                    format!("Public IPv4 addresses ({public_zones})"),
                    *public_zones,
                ));
            }
            let lcu = at.key("AWSELB", &[("productFamily", family)], Some("LCUUsage"));
            plan(
                lines,
                vec![at.rate("Load balancer capacity units", "LCU-hours", lcu)],
                None,
            )
        }
        CostFact::Nat => {
            let family = [("productFamily", "NAT Gateway")];
            plan(
                vec![at.line(
                    "NAT gateway".to_owned(),
                    hours(1),
                    "hours",
                    at.key("AmazonEC2", &family, Some("NatGateway-Hours")),
                )],
                vec![at.rate(
                    "Data processed",
                    "GB",
                    at.key("AmazonEC2", &family, Some("NatGateway-Bytes")),
                )],
                None,
            )
        }
        CostFact::Address => plan(
            vec![at.ipv4("Public IPv4 address".to_owned(), 1)],
            Vec::new(),
            None,
        ),
        CostFact::Database {
            instance_class,
            engine,
            multi_az,
            storage_gb,
            storage_type,
        } => {
            let Some(engine) = engine_name(engine) else {
                return unpriced(NOTE_ENGINE);
            };
            let deployment = if *multi_az { "Multi-AZ" } else { "Single-AZ" };
            let usage = if *multi_az {
                "Multi-AZUsage:"
            } else {
                "InstanceUsage:"
            };
            let volume = rds_storage(storage_type);
            plan(
                vec![
                    at.line(
                        format!("{instance_class}, {engine}, {deployment}"),
                        hours(1),
                        "hours",
                        at.key(
                            "AmazonRDS",
                            &[
                                ("productFamily", "Database Instance"),
                                ("instanceType", instance_class),
                                ("databaseEngine", engine),
                                ("deploymentOption", deployment),
                            ],
                            Some(usage),
                        ),
                    ),
                    at.line(
                        format!("{storage_gb} GB {storage_type}"),
                        micro(*storage_gb),
                        "GB-months",
                        at.key(
                            "AmazonRDS",
                            &[
                                ("productFamily", "Database Storage"),
                                ("databaseEngine", engine),
                                ("deploymentOption", deployment),
                                ("volumeType", &volume),
                            ],
                            None,
                        ),
                    ),
                ],
                Vec::new(),
                None,
            )
        }
        CostFact::Cache {
            node_type,
            engine,
            nodes,
        } => {
            let engine = cache_engine_name(engine);
            let key = at.key(
                "AmazonElastiCache",
                &[
                    ("productFamily", "Cache Instance"),
                    ("instanceType", node_type),
                    ("cacheEngine", &engine),
                ],
                Some("NodeUsage:"),
            );
            plan(
                vec![at.line(
                    format!("{nodes} × {node_type}, {engine}"),
                    hours(*nodes),
                    "node-hours",
                    key,
                )],
                Vec::new(),
                None,
            )
        }
        CostFact::ServerlessCache => unpriced(NOTE_SERVERLESS),
        CostFact::Bucket { bytes } => {
            let key = at.key(
                "AmazonS3",
                &[
                    ("productFamily", "Storage"),
                    ("storageClass", "General Purpose"),
                    ("volumeType", "Standard"),
                ],
                Some("TimedStorage-ByteHrs"),
            );
            plan(
                vec![at.line("Storage".to_owned(), gb_of(*bytes), "GB-months", key)],
                Vec::new(),
                Some(NOTE_BUCKET),
            )
        }
        CostFact::Table {
            bytes,
            on_demand,
            read,
            write,
        } => {
            let storage = at.key(
                "AmazonDynamoDB",
                &[
                    ("productFamily", "Database Storage"),
                    ("volumeType", "Amazon DynamoDB - Indexed DataStore"),
                ],
                Some("TimedStorage-ByteHrs"),
            );
            let mut lines =
                vec![at.line("Storage".to_owned(), gb_of(*bytes), "GB-months", storage)];
            if *on_demand {
                let requests = |group: &str, usage: &str| {
                    at.key(
                        "AmazonDynamoDB",
                        &[
                            ("productFamily", "Amazon DynamoDB PayPerRequest Throughput"),
                            ("group", group),
                        ],
                        Some(usage),
                    )
                };
                return plan(
                    lines,
                    vec![
                        at.rate(
                            "Read request units",
                            "read request units",
                            requests("DDB-ReadUnits", "ReadRequestUnits"),
                        ),
                        at.rate(
                            "Write request units",
                            "write request units",
                            requests("DDB-WriteUnits", "WriteRequestUnits"),
                        ),
                    ],
                    None,
                );
            }
            let capacity = |group: &str, usage: &str| {
                at.key(
                    "AmazonDynamoDB",
                    &[("productFamily", "Provisioned IOPS"), ("group", group)],
                    Some(usage),
                )
            };
            lines.push(at.line(
                format!("{read} read capacity units"),
                hours(*read),
                "RCU-hours",
                capacity("DDB-ReadUnits", "ReadCapacityUnit-Hrs"),
            ));
            lines.push(at.line(
                format!("{write} write capacity units"),
                hours(*write),
                "WCU-hours",
                capacity("DDB-WriteUnits", "WriteCapacityUnit-Hrs"),
            ));
            plan(lines, Vec::new(), None)
        }
        CostFact::Function { arm, memory_mb } => {
            let arm = if *arm { "-ARM" } else { "" };
            let requests = at.key(
                "AWSLambda",
                &[("group", &format!("AWS-Lambda-Requests{arm}"))],
                Some(&format!("Request{arm}")),
            );
            let duration = at.key(
                "AWSLambda",
                &[("group", &format!("AWS-Lambda-Duration{arm}"))],
                Some(&format!("Lambda-GB-Second{arm}")),
            );
            plan(
                Vec::new(),
                vec![
                    at.rate("Requests", "requests", requests),
                    at.rate(
                        &format!("Duration ({memory_mb} MB)"),
                        "GB-seconds",
                        duration,
                    ),
                ],
                None,
            )
        }
        CostFact::Queue { fifo } => {
            let queue_type = if *fifo {
                "FIFO (first-in, first-out)"
            } else {
                "Standard"
            };
            let key = at.key(
                "AWSQueueService",
                &[("group", "SQS-APIRequest-Tier1"), ("queueType", queue_type)],
                None,
            );
            plan(Vec::new(), vec![at.rate("Requests", "requests", key)], None)
        }
        CostFact::Bus => {
            let key = at.key(
                "AWSEvents",
                &[("eventType", "Custom Event"), ("operation", "PutEvents")],
                None,
            );
            plan(
                Vec::new(),
                vec![at.rate("Custom events", "events (64 KB)", key)],
                None,
            )
        }
        CostFact::Secret => plan(
            vec![at.line(
                "Secret".to_owned(),
                MICRO,
                "secret-months",
                at.key("AWSSecretsManager", &[("productFamily", "Secret")], None),
            )],
            vec![at.rate(
                "API calls",
                "API calls",
                at.key(
                    "AWSSecretsManager",
                    &[("productFamily", "API Request")],
                    None,
                ),
            )],
            None,
        ),
        CostFact::Parameter { advanced } => {
            if *advanced {
                unpriced(NOTE_ADVANCED)
            } else {
                free()
            }
        }
        CostFact::Topic { fifo: true } => unpriced(NOTE_FIFO_TOPIC),
        CostFact::Topic { fifo: false } => {
            let key = at.key(
                "AmazonSNS",
                &[
                    ("productFamily", "API Request"),
                    ("group", "SNS-Requests-Tier1"),
                ],
                Some("Requests-Tier1"),
            );
            plan(
                Vec::new(),
                vec![at.rate(
                    "Publishes (the first million a month are free)",
                    "requests (64 KB)",
                    key,
                )],
                Some(NOTE_TOPIC),
            )
        }
        CostFact::Cdn { .. } => unpriced(NOTE_CDN),
        CostFact::Dns => {
            let key = at.key(
                "AmazonRoute53",
                &[("productFamily", "DNS Query")],
                Some("DNS-Queries"),
            );
            plan(
                Vec::new(),
                vec![at.rate(
                    "DNS queries (alias queries to AWS resources are free)",
                    "queries",
                    key,
                )],
                Some(NOTE_ZONE),
            )
        }
        CostFact::Api => {
            let key = at.key(
                "AmazonApiGateway",
                &[
                    ("productFamily", "API Calls"),
                    ("operation", "ApiGatewayHttpApi"),
                ],
                Some("ApiGatewayHttpRequest"),
            );
            plan(
                Vec::new(),
                vec![at.rate("Requests", "requests (512 KB)", key)],
                None,
            )
        }
        // KMS usage types carry the whole region name ("us-east-1-KMS-Keys"): found by family alone.
        CostFact::Key { rotation } => plan(
            vec![at.line(
                "Customer managed key".to_owned(),
                MICRO,
                "key-months",
                at.key("awskms", &[("productFamily", "Encryption Key")], None),
            )],
            vec![at.rate(
                "Requests (by you and by the services that use the key)",
                "requests",
                at.key(
                    "awskms",
                    &[
                        ("productFamily", "API Request"),
                        ("group", "awskms-APIRequest-All"),
                    ],
                    None,
                ),
            )],
            rotation.then_some(NOTE_ROTATION),
        ),
        CostFact::Efs {
            throughput,
            infrequent_access,
        } => {
            let storage = |label: &str, class: &str, usage: &str| {
                let filters = [("productFamily", "Storage"), ("storageClass", class)];
                at.rate(
                    label,
                    "GB-months",
                    at.key("AmazonEFS", &filters, Some(usage)),
                )
            };
            let access = |label: &str, operation: &str| {
                let filters = [
                    ("productFamily", "Storage"),
                    ("storageClass", "EFS Storage"),
                    ("operation", operation),
                ];
                let key = at.key("AmazonEFS", &filters, Some("ETDataAccess-Bytes"));
                at.rate(label, "GB", key)
            };
            let mut rates = vec![storage(
                "Standard storage",
                "General Purpose",
                "TimedStorage-ByteHrs",
            )];
            if *infrequent_access {
                rates.push(storage(
                    "Infrequent Access storage",
                    "Infrequent Access",
                    "IATimedStorage-ByteHrs",
                ));
            }
            if throughput == "elastic" {
                rates.push(access("Elastic throughput: reads", "Read"));
                rates.push(access("Elastic throughput: writes", "Write"));
            }
            let note = (throughput == "provisioned").then_some(NOTE_EFS_PROVISIONED);
            plan(Vec::new(), rates, note)
        }
        CostFact::Stream {
            mode,
            shards,
            retention_hours,
        } => {
            let kinesis = |group: &str, usage: &str| {
                let filters = [("productFamily", "Kinesis Streams"), ("group", group)];
                at.key("AmazonKinesis", &filters, Some(usage))
            };
            let extended = *retention_hours > 24;
            let long_term = *retention_hours > 168;
            if mode == "on-demand" {
                let mut rates = vec![at.rate(
                    "Data written",
                    "GB",
                    kinesis("OnDemand", "OnDemand-BilledIncomingBytes"),
                )];
                if extended {
                    rates.push(at.rate(
                        "Retention past 24 hours, up to 7 days",
                        "GB-months",
                        kinesis("OnDemand", "OnDemand-ExtendedRetention-ByteHrs"),
                    ));
                }
                if long_term {
                    rates.push(at.rate(
                        "Retention past 7 days",
                        "GB-months",
                        kinesis("OnDemand", "OnDemand-LongTermRetention-ByteHrs"),
                    ));
                }
                let stream = at.line(
                    "On-demand stream".to_owned(),
                    hours(1),
                    "stream-hours",
                    kinesis("OnDemand", "OnDemand-StreamHour"),
                );
                return plan(vec![stream], rates, None);
            }
            let count = format!("{shards} shard{}", if *shards == 1 { "" } else { "s" });
            let mut lines = vec![at.line(
                count.clone(),
                hours(*shards),
                "shard-hours",
                kinesis("Provisioned shard hour", "Storage-ShardHour"),
            )];
            if extended {
                lines.push(at.line(
                    format!("Retention past 24 hours, up to 7 days ({count})"),
                    hours(*shards),
                    "shard-hours",
                    kinesis("Addon shard hour", "Extended-ShardHour"),
                ));
            }
            let mut rates = vec![at.rate(
                "PUT payload units",
                "units (25 KB)",
                kinesis("Payload Units", "PutRequestPayloadUnits"),
            )];
            if long_term {
                rates.push(at.rate(
                    "Retention past 7 days",
                    "GB-months",
                    kinesis(
                        "Long-term Data Retention GB-month",
                        "LongTermRetention-ByteHrs",
                    ),
                ));
            }
            plan(lines, rates, None)
        }
    }
}

/// The price shown for a per-use rate: the first tier that costs something (SNS gives its first
/// million publishes free), else the first.
pub fn per_use_price(price: &Price) -> Option<String> {
    price
        .tiers
        .iter()
        .find(|t| to_scaled(&t.price, 10) > 0)
        .or_else(|| price.tiers.first())
        .map(|t| plain_price(&t.price))
}

/// Every price the plans need, once each, in the order first needed.
pub fn keys_of(plans: &[Plan]) -> Vec<PriceKey> {
    let mut seen = HashSet::new();
    let mut keys = Vec::new();
    for p in plans {
        let all = p
            .lines
            .iter()
            .map(|l| &l.key)
            .chain(p.per_use.iter().map(|r| &r.key));
        for key in all {
            if seen.insert(key.id()) {
                keys.push(key.clone());
            }
        }
    }
    keys
}

type Prices = HashMap<String, Option<Price>>;

/// One resource's charges with AWS's prices: its fields, its cents, and how many monthly lines
/// have no price.
struct Charges {
    charge: String,
    lines: Vec<CostLine>,
    per_use: Vec<CostRate>,
    cents: Option<i128>,
    missing: usize,
    note: Option<String>,
}

fn charges_of(plan: &Plan, prices: Option<&Prices>) -> Charges {
    let price_of = |key: &PriceKey| prices.and_then(|p| p.get(&key.id()).cloned().flatten());
    let mut sum: Option<i128> = None;
    let mut missing = 0;
    let lines = plan
        .lines
        .iter()
        .map(|l| {
            let price = price_of(&l.key);
            if prices.is_some() && price.is_none() {
                missing += 1;
            }
            let cents = price.as_ref().map(|p| cents_of(l.quantity, p));
            if let Some(c) = cents {
                sum = Some(sum.unwrap_or(0) + c);
            }
            CostLine {
                label: l.label.clone(),
                quantity: from_scaled(l.quantity, 6),
                unit: l.unit.clone(),
                unit_price: price.as_ref().and_then(|p| marginal_price(l.quantity, p)),
                monthly: cents.map(format_cents),
            }
        })
        .collect();
    let per_use = plan
        .per_use
        .iter()
        .map(|rate| CostRate {
            label: rate.label.clone(),
            unit: rate.unit.clone(),
            unit_price: price_of(&rate.key).and_then(|p| per_use_price(&p)),
        })
        .collect();
    Charges {
        charge: plan.charge.to_owned(),
        lines,
        per_use,
        cents: sum,
        missing,
        note: plan.note.map(str::to_owned),
    }
}

/// Every resource's charges, the total and the lines without a price (`prices` None: none to be
/// had; empty when nothing needed one, so nothing was asked of AWS).
fn priced<T, I>(
    items: Vec<T>,
    plans: &[Plan],
    prices: Option<&Prices>,
    build: impl Fn(T, Charges) -> I,
) -> (Vec<I>, Option<String>, usize) {
    let mut total = 0;
    let mut unpriced = 0;
    let out = items
        .into_iter()
        .zip(plans)
        .map(|(item, plan)| {
            let charges = charges_of(plan, prices);
            total += charges.cents.unwrap_or(0);
            unpriced += charges.missing;
            build(item, charges)
        })
        .collect();
    (out, prices.map(|_| format_cents(total)), unpriced)
}

/// The answer's `source` and `savedOn`: None without prices.
fn source_of(prices: Option<&Prices>, origin: &PriceOrigin) -> (Option<String>, Option<String>) {
    match prices.filter(|p| !p.is_empty()) {
        Some(_) => (
            Some(origin.source.to_owned()),
            (origin.source == "saved")
                .then(|| origin.saved_on.clone())
                .flatten(),
        ),
        None => (None, None),
    }
}

/// The estimate of tagged resources.
pub fn estimate(
    resources: Vec<TaggedResource>,
    plans: &[Plan],
    prices: Option<&Prices>,
    region: &str,
    problem: Option<CostProblem>,
    origin: &PriceOrigin,
) -> TagCost {
    let (source, saved_on) = source_of(prices, origin);
    let (items, total, unpriced) = priced(resources, plans, prices, |r, c| CostItem {
        arn: r.arn,
        service: r.service,
        kind: r.kind,
        id: r.id,
        name: r.name,
        vpc_id: r.vpc_id,
        charge: c.charge,
        lines: c.lines,
        per_use: c.per_use,
        monthly: c.cents.map(format_cents),
        note: c.note,
    });
    TagCost {
        region: region.to_owned(),
        currency: "USD".to_owned(),
        hours_per_month: HOURS_PER_MONTH,
        source,
        saved_on,
        problem,
        items,
        total,
        unpriced,
    }
}

/// A resource described by the caller (POST /cost/estimate): what it is, without an ARN.
#[derive(Debug, Clone, PartialEq)]
pub struct EstimateRequestItem {
    pub id: String,
    pub name: String,
    pub service: String,
    pub kind: String,
    pub fact: Option<CostFact>,
}

/// The estimate of resources that don't exist yet.
pub fn estimate_items(
    items: Vec<EstimateRequestItem>,
    plans: &[Plan],
    prices: Option<&Prices>,
    region: &str,
    problem: Option<CostProblem>,
    origin: &PriceOrigin,
) -> CostEstimate {
    let (source, saved_on) = source_of(prices, origin);
    let (items, total, unpriced) = priced(items, plans, prices, |i, c| EstimateItem {
        id: i.id,
        name: i.name,
        service: i.service,
        kind: i.kind,
        charge: c.charge,
        lines: c.lines,
        per_use: c.per_use,
        monthly: c.cents.map(format_cents),
        note: c.note,
    });
    CostEstimate {
        region: region.to_owned(),
        currency: "USD".to_owned(),
        hours_per_month: HOURS_PER_MONTH,
        source,
        saved_on,
        problem,
        items,
        total,
        unpriced,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn price(tiers: &[(&str, Option<&str>, &str)]) -> Price {
        Price {
            tiers: tiers
                .iter()
                .map(|(b, e, p)| Tier {
                    begin: (*b).into(),
                    end: e.map(Into::into),
                    price: (*p).into(),
                })
                .collect(),
        }
    }

    #[test]
    fn money() {
        let t3 = price(&[("0", None, "0.0104000000")]);
        assert_eq!(cents_of(hours(1), &t3), 759);
        assert_eq!(format_cents(759), "7.59");
        // 730 × 0.0225 = 16.425: half up.
        assert_eq!(cents_of(hours(1), &price(&[("0", None, "0.0225")])), 1643);
        assert_eq!(plain_price("0.0104000000"), "0.0104");
        assert_eq!(plain_price("0.0000000000"), "0");
        assert_eq!(plain_price("0.4000000000"), "0.4");
        assert_eq!(from_scaled(gb_of(1 << 30), 6), "1");
        assert_eq!(from_scaled(gb_of(1234), 6), "0.000001");
        assert_eq!(format_cents(5), "0.05");
        // DynamoDB storage: the first 25 GB are free.
        let ddb = price(&[("0", Some("25"), "0"), ("25", None, "0.25")]);
        assert_eq!(cents_of(micro(30), &ddb), 125);
        assert_eq!(marginal_price(micro(10), &ddb).as_deref(), Some("0"));
        assert_eq!(marginal_price(micro(25), &ddb).as_deref(), Some("0"));
        assert_eq!(marginal_price(micro(26), &ddb).as_deref(), Some("0.25"));
        assert_eq!(marginal_price(0, &ddb).as_deref(), Some("0"));
    }

    #[test]
    fn region_prefixes() {
        assert_eq!(
            without_region("USE1-PublicIPv4:InUseAddress"),
            "PublicIPv4:InUseAddress"
        );
        assert_eq!(without_region("EU-BoxUsage:t3.micro"), "BoxUsage:t3.micro");
        assert_eq!(without_region("BoxUsage:t3.micro"), "BoxUsage:t3.micro");
        assert_eq!(
            without_region("TS-LoadBalancerUsage"),
            "TS-LoadBalancerUsage"
        );
        assert_eq!(without_region("Outposts-LCUUsage"), "Outposts-LCUUsage");
        assert_eq!(
            without_region("Multi-AZUsage:db.t3.micro"),
            "Multi-AZUsage:db.t3.micro"
        );
    }

    #[test]
    fn chooses_the_product_with_the_usage() {
        let product = |sku: &str, usage: &str, price: &str| {
            format!(
                r#"{{"product":{{"sku":"{sku}","attributes":{{"usagetype":"{usage}"}}}},"terms":{{"OnDemand":{{"{sku}.T":{{"priceDimensions":{{"{sku}.T.R":{{"beginRange":"0","endRange":"Inf","unit":"Hrs","pricePerUnit":{{"USD":"{price}"}}}}}}}}}}}}}}"#
            )
        };
        let list = vec![
            product("B", "TS-LoadBalancerUsage", "0.005"),
            product("A", "LoadBalancerUsage", "0.0225"),
        ];
        let p = choose_price(&list, Some("LoadBalancerUsage")).expect("a price");
        assert_eq!(p.tiers[0].price, "0.0225");
        assert_eq!(p.tiers[0].end, None);
        assert!(choose_price(&list, Some("Nope")).is_none());
    }

    #[test]
    fn plans() {
        let free = plan_of("ec2", "subnet", None, "us-east-1");
        assert_eq!(free.charge, "free");
        assert_eq!(plan_of("iam", "role", None, "us-east-1").charge, "free");
        assert_eq!(
            plan_of("kinesis", "stream", None, "us-east-1").note,
            Some(NOTE_UNKNOWN)
        );
        let web = CostFact::Instance {
            instance_type: "t3.micro".into(),
            platform: "Linux".into(),
            tenancy: "Shared".into(),
            running: true,
            public_ip: true,
        };
        let p = plan_of("ec2", "instance", Some(&web), "us-east-1");
        assert_eq!(p.charge, "fixed");
        assert_eq!(p.lines.len(), 2);
        assert_eq!(p.lines[0].label, "t3.micro, Linux");
        assert_eq!(p.lines[0].key.usage.as_deref(), Some("BoxUsage:"));
        let queue = plan_of(
            "sqs",
            "queue",
            Some(&CostFact::Queue { fifo: false }),
            "us-east-1",
        );
        assert_eq!(queue.charge, "use");
        assert_eq!(keys_of(&[p.clone(), p, queue]).len(), 3);
    }

    #[test]
    fn plans_of_the_tier_b_kinds() {
        let region = "us-east-1";
        assert_eq!(
            plan_of("autoscaling", "auto-scaling-group", None, region).charge,
            "free"
        );
        assert_eq!(
            plan_of("ec2", "launch-template", None, region).charge,
            "free"
        );
        let topic = plan_of(
            "sns",
            "topic",
            Some(&CostFact::Topic { fifo: false }),
            region,
        );
        assert_eq!(topic.charge, "use");
        assert_eq!(topic.note, Some(NOTE_TOPIC));
        assert_eq!(
            topic.per_use[0].label,
            "Publishes (the first million a month are free)"
        );
        assert_eq!(
            topic.per_use[0].key.id(),
            "AmazonSNS|regionCode=us-east-1|locationType=AWS Region|productFamily=API Request|group=SNS-Requests-Tier1|Requests-Tier1"
        );
        let fifo = plan_of(
            "sns",
            "topic",
            Some(&CostFact::Topic { fifo: true }),
            region,
        );
        assert_eq!(
            (fifo.charge, fifo.note),
            ("unpriced", Some(NOTE_FIFO_TOPIC))
        );
        let cdn = CostFact::Cdn {
            price_class: "PriceClass_100".into(),
        };
        let cdn = plan_of("cloudfront", "distribution", Some(&cdn), region);
        assert_eq!((cdn.charge, cdn.note), ("unpriced", Some(NOTE_CDN)));
        let dns = plan_of("route53", "hostedzone", Some(&CostFact::Dns), region);
        assert_eq!((dns.charge, dns.note), ("use", Some(NOTE_ZONE)));
        assert_eq!(dns.per_use[0].unit, "queries");
        assert_eq!(dns.per_use[0].key.usage.as_deref(), Some("DNS-Queries"));
        let api = plan_of("apigateway", "api", Some(&CostFact::Api), region);
        assert_eq!((api.charge, api.note), ("use", None));
        assert_eq!(api.per_use[0].unit, "requests (512 KB)");
        assert_eq!(
            api.per_use[0].key.usage.as_deref(),
            Some("ApiGatewayHttpRequest")
        );
        // Without a fact, the new kinds the console doesn't read are unknown.
        assert_eq!(
            plan_of("sns", "topic", None, region).note,
            Some(NOTE_UNKNOWN)
        );
    }

    #[test]
    fn plans_of_files_streams_and_keys() {
        let region = "us-east-1";
        let labels = |p: &Plan| -> (Vec<String>, Vec<String>) {
            (
                p.lines.iter().map(|l| l.label.clone()).collect(),
                p.per_use.iter().map(|r| r.label.clone()).collect(),
            )
        };
        let key = plan_of(
            "kms",
            "key",
            Some(&CostFact::Key { rotation: true }),
            region,
        );
        assert_eq!((key.charge, key.note), ("fixed", Some(NOTE_ROTATION)));
        assert_eq!(key.lines[0].quantity, MICRO);
        assert_eq!(key.lines[0].unit, "key-months");
        assert_eq!(
            key.lines[0].key.id(),
            "awskms|regionCode=us-east-1|locationType=AWS Region|productFamily=Encryption Key|"
        );
        assert_eq!(
            key.per_use[0].key.id(),
            "awskms|regionCode=us-east-1|locationType=AWS Region|productFamily=API Request|group=awskms-APIRequest-All|"
        );
        let plain = plan_of(
            "kms",
            "key",
            Some(&CostFact::Key { rotation: false }),
            region,
        );
        assert_eq!(plain.note, None);

        let efs = |throughput: &str, infrequent_access: bool| {
            let fact = CostFact::Efs {
                throughput: throughput.into(),
                infrequent_access,
            };
            plan_of("elasticfilesystem", "file-system", Some(&fact), region)
        };
        let elastic = efs("elastic", true);
        assert_eq!((elastic.charge, elastic.note), ("use", None));
        assert_eq!(
            labels(&elastic).1,
            [
                "Standard storage",
                "Infrequent Access storage",
                "Elastic throughput: reads",
                "Elastic throughput: writes"
            ]
        );
        assert_eq!(
            elastic.per_use[2].key.id(),
            "AmazonEFS|regionCode=us-east-1|locationType=AWS Region|productFamily=Storage|storageClass=EFS Storage|operation=Read|ETDataAccess-Bytes"
        );
        let bursting = efs("bursting", false);
        assert_eq!(labels(&bursting).1, ["Standard storage"]);
        assert_eq!(bursting.per_use[0].unit, "GB-months");
        assert_eq!(efs("provisioned", false).note, Some(NOTE_EFS_PROVISIONED));

        let stream = |mode: &str, shards: i64, retention_hours: i64| {
            let fact = CostFact::Stream {
                mode: mode.into(),
                shards,
                retention_hours,
            };
            plan_of("kinesis", "stream", Some(&fact), region)
        };
        let provisioned = stream("provisioned", 2, 200);
        assert_eq!(provisioned.charge, "fixed");
        assert_eq!(
            labels(&provisioned),
            (
                vec![
                    "2 shards".to_owned(),
                    "Retention past 24 hours, up to 7 days (2 shards)".to_owned()
                ],
                vec![
                    "PUT payload units".to_owned(),
                    "Retention past 7 days".to_owned()
                ]
            )
        );
        assert_eq!(provisioned.lines[0].quantity, hours(2));
        assert_eq!(
            provisioned.lines[1].key.id(),
            "AmazonKinesis|regionCode=us-east-1|locationType=AWS Region|productFamily=Kinesis Streams|group=Addon shard hour|Extended-ShardHour"
        );
        assert_eq!(labels(&stream("provisioned", 1, 24)).0, ["1 shard"]);
        let on_demand = stream("on-demand", 4, 48);
        assert_eq!(on_demand.lines[0].quantity, hours(1));
        assert_eq!(
            labels(&on_demand),
            (
                vec!["On-demand stream".to_owned()],
                vec![
                    "Data written".to_owned(),
                    "Retention past 24 hours, up to 7 days".to_owned()
                ]
            )
        );
        assert_eq!(labels(&stream("on-demand", 1, 24)).1, ["Data written"]);
        assert_eq!(labels(&stream("on-demand", 1, 8760)).1.len(), 3);
        // Without a fact (the service didn't answer), they are unknown.
        assert_eq!(plan_of("kms", "key", None, region).note, Some(NOTE_UNKNOWN));
    }

    #[test]
    fn per_use_shows_the_first_tier_that_costs_something() {
        let sns = price(&[
            ("0", Some("1000000"), "0.0000000000"),
            ("1000000", None, "0.0000005000"),
        ]);
        assert_eq!(per_use_price(&sns).as_deref(), Some("0.0000005"));
        let free = price(&[("0", None, "0.0000000000")]);
        assert_eq!(per_use_price(&free).as_deref(), Some("0"));
        assert_eq!(per_use_price(&price(&[])), None);
        let flat = price(&[("0", None, "0.20")]);
        assert_eq!(per_use_price(&flat).as_deref(), Some("0.2"));
        // In a charge: the per-use rate shows it.
        let topic = plan_of(
            "sns",
            "topic",
            Some(&CostFact::Topic { fifo: false }),
            "us-east-1",
        );
        let prices: Prices = HashMap::from([(topic.per_use[0].key.id(), Some(sns))]);
        let got = charges_of(&topic, Some(&prices));
        assert_eq!(got.per_use[0].unit_price.as_deref(), Some("0.0000005"));
        assert_eq!(got.cents, None);
    }

    #[test]
    fn saved_prices_pick_as_get_products() {
        let saved: SavedPrices = serde_json::from_str(
            r#"{"version":1,"region":"us-east-1","savedOn":"2026-12-04",
            "implied":{"regionCode":"us-east-1","locationType":"AWS Region"},
            "products":{"AmazonEC2":[
              {"sku":"B","usage":"BoxUsage:t3.micro","attrs":{"instanceType":"t3.micro","tenancy":"Shared"},"tiers":[{"begin":"0","end":null,"price":"0.0104000000"}]},
              {"sku":"A","usage":"USE1-BoxUsage:t3.micro","attrs":{"instanceType":"t3.micro","tenancy":"Shared"},"tiers":[{"begin":"0","end":null,"price":"0.0200000000"}]},
              {"sku":"C","usage":"DedicatedUsage:t3.micro","attrs":{"instanceType":"t3.micro","tenancy":"Dedicated"},"tiers":[{"begin":"0","end":null,"price":"0.0300000000"}]}
            ]}}"#,
        )
        .unwrap();
        let key = |region: &str, tenancy: &str, usage: &str| PriceKey {
            service: "AmazonEC2".into(),
            filters: vec![
                ("regionCode".into(), region.into()),
                ("locationType".into(), "AWS Region".into()),
                ("instanceType".into(), "t3.micro".into()),
                ("tenancy".into(), tenancy.into()),
            ],
            usage: Some(usage.into()),
        };
        // The first by SKU, with the region prefix of the usage type ignored.
        assert_eq!(
            saved_price(&saved, &key("us-east-1", "Shared", "BoxUsage:")),
            Some(price(&[("0", None, "0.0200000000")]))
        );
        assert_eq!(
            saved_price(&saved, &key("us-east-1", "Dedicated", "DedicatedUsage:")),
            Some(price(&[("0", None, "0.0300000000")]))
        );
        // Another region, or a filter no product matches: no price.
        assert_eq!(
            saved_price(&saved, &key("eu-west-1", "Shared", "BoxUsage:")),
            None
        );
        assert_eq!(
            saved_price(&saved, &key("us-east-1", "Host", "BoxUsage:")),
            None
        );
        let origin = PriceOrigin {
            source: "saved",
            saved_on: Some("2026-12-04".into()),
        };
        let found: Prices = HashMap::from([("k".to_owned(), None)]);
        assert_eq!(
            source_of(Some(&found), &origin),
            (Some("saved".into()), Some("2026-12-04".into()))
        );
        assert_eq!(
            source_of(Some(&found), &PriceOrigin::live()),
            (Some("aws".into()), None)
        );
        assert_eq!(source_of(None, &origin), (None, None));
    }
}
