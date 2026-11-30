//! Request DTOs. Responses are the domain's read models.

use serde::{Deserialize, Deserializer, Serialize};
use validator::Validate;

use crate::domain::{Direction, NewRule, NewSubnet};

#[derive(Debug, Deserialize, Default, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum TemplateRequest {
    #[default]
    None,
    ThreeTier,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateVpcRequest {
    #[serde(default)]
    #[validate(length(max = 256, message = "At most 256 characters"))]
    pub name: String,
    #[serde(default)]
    pub cidr: String,
    #[serde(default)]
    pub template: TemplateRequest,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateSubnetRequest {
    #[serde(default)]
    #[validate(length(max = 256, message = "At most 256 characters"))]
    pub name: String,
    #[serde(default)]
    pub cidr: String,
    #[serde(default)]
    #[validate(length(max = 32))]
    pub availability_zone: String,
    #[serde(default)]
    pub auto_assign_public_ip: bool,
}

impl From<CreateSubnetRequest> for NewSubnet {
    fn from(r: CreateSubnetRequest) -> Self {
        Self {
            name: r.name.trim().to_owned(),
            cidr: r.cidr,
            availability_zone: Some(r.availability_zone.trim().to_owned())
                .filter(|z| !z.is_empty()),
            auto_assign_public_ip: r.auto_assign_public_ip,
        }
    }
}

#[derive(Debug, Deserialize, Validate)]
pub struct NameRequest {
    #[serde(default)]
    #[validate(length(max = 256, message = "At most 256 characters"))]
    pub name: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateRouteRequest {
    #[serde(default)]
    pub destination: String,
    #[serde(default)]
    pub target: String,
}

/// Tells a missing field (None) from an explicit null (Some(None)).
fn present<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::deserialize(d).map(Some)
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct SetRouteTableRequest {
    /// Null: use the main route table. Required, so a typo can't disassociate a subnet.
    #[serde(default, deserialize_with = "present")]
    #[validate(required(message = "Choose a route table"))]
    pub route_table_id: Option<Option<String>>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateGroupRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    #[validate(length(max = 255, message = "At most 255 characters"))]
    pub description: String,
}

#[derive(Debug, Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum DirectionRequest {
    Inbound,
    Outbound,
}

impl From<DirectionRequest> for Direction {
    fn from(d: DirectionRequest) -> Self {
        match d {
            DirectionRequest::Inbound => Self::Inbound,
            DirectionRequest::Outbound => Self::Outbound,
        }
    }
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ProtocolRequest {
    Tcp,
    Udp,
    Icmp,
    All,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateRuleRequest {
    pub direction: DirectionRequest,
    pub protocol: ProtocolRequest,
    pub from_port: Option<i32>,
    pub to_port: Option<i32>,
    #[serde(default)]
    pub peer: String,
    #[serde(default)]
    #[validate(length(max = 255, message = "At most 255 characters"))]
    pub description: String,
}

impl From<CreateRuleRequest> for NewRule {
    fn from(r: CreateRuleRequest) -> Self {
        let protocol = match r.protocol {
            ProtocolRequest::Tcp => "tcp",
            ProtocolRequest::Udp => "udp",
            ProtocolRequest::Icmp => "icmp",
            ProtocolRequest::All => "all",
        };
        Self {
            direction: r.direction.into(),
            protocol: protocol.into(),
            from_port: r.from_port,
            to_port: r.to_port,
            peer: r.peer.trim().to_owned(),
            description: r.description.trim().to_owned(),
        }
    }
}

#[derive(Debug, Deserialize, Validate)]
pub struct DirectionQuery {
    #[validate(required(message = "direction is required"))]
    pub direction: Option<DirectionRequest>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct DestinationQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 64, message = "destination is required"))]
    pub destination: String,
}
