use std::collections::BTreeMap;

use serde::Serialize;

/// Sorted by key, as the Next.js API sorts them.
pub type Tags = BTreeMap<String, String>;

/// A resource and its tags, as a service returns them.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub arn: String,
    pub tags: Tags,
    /// Known without another call (a database's subnet group names it).
    pub vpc_id: Option<String>,
}

/// What an ARN names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArnParts {
    pub service: String,
    pub kind: String,
    pub id: String,
}

/// Read from the resource's own service: its VPC, and a security group's name.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Extra {
    pub vpc_id: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaggedResource {
    pub arn: String,
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    pub vpc_id: Option<String>,
    pub tags: Tags,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TagValueCount {
    pub value: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TagSummary {
    pub key: String,
    pub values: Vec<TagValueCount>,
}

/// A tagged resource in the diagram: where it sits, without its tags.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiagramNode {
    pub arn: String,
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    pub vpc_id: Option<String>,
    /// The subnets an instance, load balancer, database, cache or function in a VPC is in. Sorted.
    pub subnet_ids: Vec<String>,
    /// A subnet's Availability Zone.
    pub zone: Option<String>,
    /// A subnet's route table sends traffic to an internet gateway.
    pub public: Option<bool>,
}

/// `listener`, `target`, `trigger`, `rule`, `network`, `subscription` (topic → queue or
/// function), `origin` (distribution → bucket or load balancer), `alias` (hosted zone → what its
/// alias records point to), `integration` (HTTP API → function), `member` (Auto Scaling group →
/// its instances) or `encryption` (a bucket, queue, table, secret, database, file system or
/// stream → the tagged KMS key it is encrypted with), as in the Next.js API. Ordered by its fields, as the Next.js API sorts them.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, PartialOrd, Ord)]
pub struct DiagramLink {
    pub from: String,
    pub to: String,
    pub kind: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TagDiagram {
    pub nodes: Vec<DiagramNode>,
    pub links: Vec<DiagramLink>,
}

/// A subnet's zone, and whether its route table leads to an internet gateway.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SubnetFact {
    pub zone: Option<String>,
    pub public: bool,
}

/// The subnets and security groups of a resource, by its ARN.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Place {
    pub arn: String,
    pub subnet_ids: Vec<String>,
    pub group_ids: Vec<String>,
}

/// A security group rule letting `from_group` in to `group`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupRule {
    pub group: String,
    pub from_group: String,
    pub label: String,
}

/// What the services say about how resources link. Link ends are ARNs; an instance is
/// `arn:aws:ec2:::instance/<id>`, as only its ID is known.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Wiring {
    pub subnets: std::collections::HashMap<String, SubnetFact>,
    pub places: Vec<Place>,
    pub links: Vec<DiagramLink>,
    pub group_rules: Vec<GroupRule>,
}

/// A monthly charge of a resource. Decimals are strings, so both APIs give the same digits.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostLine {
    pub label: String,
    /// "730" hours, "20" GB, "0.000012" GB.
    pub quantity: String,
    pub unit: String,
    /// AWS's price of one unit: the tier the quantity reaches. None without a price.
    pub unit_price: Option<String>,
    /// In dollars, rounded to cents ("7.59"). None without a price.
    pub monthly: Option<String>,
}

/// A price paid per use, not added to the total.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostRate {
    pub label: String,
    pub unit: String,
    pub unit_price: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostItem {
    pub arn: String,
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    pub vpc_id: Option<String>,
    /// `fixed`, `use`, `free` or `unpriced`.
    pub charge: String,
    pub lines: Vec<CostLine>,
    pub per_use: Vec<CostRate>,
    pub monthly: Option<String>,
    pub note: Option<String>,
}

/// `NO_CREDENTIALS`, `NO_PRICES`, `ACCESS_DENIED` or `PRICE_LIST_FAILED`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CostProblem {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TagCost {
    pub region: String,
    pub currency: String,
    pub hours_per_month: i64,
    /// `aws` (the Price List API), `saved` (`make prices`), or None without prices.
    pub source: Option<String>,
    /// The day the saved prices were made, when `source` is `saved`.
    pub saved_on: Option<String>,
    pub problem: Option<CostProblem>,
    pub items: Vec<CostItem>,
    pub total: Option<String>,
    pub unpriced: usize,
}

/// A resource of a design, priced before it exists: its own ID, no ARN.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EstimateItem {
    pub id: String,
    pub name: String,
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub charge: String,
    pub lines: Vec<CostLine>,
    pub per_use: Vec<CostRate>,
    pub monthly: Option<String>,
    pub note: Option<String>,
}

/// The same answer as `TagCost`, for resources described by the caller.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostEstimate {
    pub region: String,
    pub currency: String,
    pub hours_per_month: i64,
    pub source: Option<String>,
    pub saved_on: Option<String>,
    pub problem: Option<CostProblem>,
    pub items: Vec<EstimateItem>,
    pub total: Option<String>,
    pub unpriced: usize,
}
