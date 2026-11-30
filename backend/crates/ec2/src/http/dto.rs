//! Request DTOs. Responses are the domain's read models.

use serde::Deserialize;
use validator::Validate;

use crate::{
    domain::{Action, Launch, PublicIp},
    error::Ec2Error,
};

const fn d1() -> i32 {
    1
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum PublicIpRequest {
    #[default]
    Subnet,
    On,
    Off,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    #[serde(default)]
    #[validate(length(max = 256, message = "At most 256 characters"))]
    pub name: String,
    #[serde(default)]
    pub image_id: String,
    #[serde(default)]
    pub instance_type: String,
    #[serde(default)]
    #[validate(length(max = 255))]
    pub key_name: String,
    #[serde(default)]
    pub subnet_id: String,
    #[serde(default)]
    pub group_ids: Vec<String>,
    #[serde(default)]
    pub public_ip: PublicIpRequest,
    pub volume_size: Option<i32>,
    #[serde(default)]
    pub user_data: String,
    #[serde(default = "d1")]
    #[validate(range(min = 1, max = 20, message = "Count: 1–20"))]
    pub count: i32,
}

impl From<LaunchRequest> for Launch {
    fn from(r: LaunchRequest) -> Self {
        Self {
            name: r.name.trim().to_owned(),
            image_id: r.image_id,
            instance_type: r.instance_type,
            key_name: r.key_name,
            subnet_id: r.subnet_id,
            group_ids: r.group_ids,
            public_ip: match r.public_ip {
                PublicIpRequest::Subnet => PublicIp::Subnet,
                PublicIpRequest::On => PublicIp::On,
                PublicIpRequest::Off => PublicIp::Off,
            },
            volume_size: r.volume_size,
            user_data: r.user_data,
            count: r.count,
        }
    }
}

#[derive(Deserialize, Validate)]
pub struct ActionRequest {
    /// Text, so an unknown action is an error on the field.
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    #[validate(length(min = 1, max = 100, message = "Select 1 to 100 instances"))]
    pub ids: Vec<String>,
}

impl ActionRequest {
    pub fn action(&self) -> Result<Action, Ec2Error> {
        match self.action.as_str() {
            "start" => Ok(Action::Start),
            "stop" => Ok(Action::Stop),
            "reboot" => Ok(Action::Reboot),
            "terminate" => Ok(Action::Terminate),
            _ => Err(Ec2Error::field("action", "Unknown action")),
        }
    }
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ChangeTypeRequest {
    #[serde(default)]
    pub instance_type: String,
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum KeyTypeRequest {
    #[default]
    Rsa,
    Ed25519,
}

#[derive(Deserialize, Validate)]
pub struct CreateKeyPairRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default, rename = "type")]
    pub kind: KeyTypeRequest,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct TemplateLaunchRequest {
    #[serde(default)]
    #[validate(range(min = 1, message = "Choose a version"))]
    pub version: i64,
    #[serde(default = "d1")]
    #[validate(range(min = 1, max = 20, message = "Count: 1–20"))]
    pub count: i32,
    #[serde(default)]
    pub subnet_id: String,
}

#[derive(Deserialize, Validate)]
pub struct ImagesQuery {
    #[serde(default)]
    #[validate(length(max = 128))]
    pub search: String,
}

#[derive(Deserialize, Validate)]
pub struct NameQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 255, message = "name is required"))]
    pub name: String,
}
