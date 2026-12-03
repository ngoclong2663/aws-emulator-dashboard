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
