//! Read models serialize as they are (camelCase), matching `web/src/features/ec2/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GroupRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: Option<String>,
    pub state: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub image_id: String,
    pub architecture: String,
    pub private_ip: Option<String>,
    pub public_ip: Option<String>,
    pub availability_zone: String,
    pub subnet_id: Option<String>,
    pub vpc_id: Option<String>,
    pub key_name: Option<String>,
    pub launched_at: Option<String>,
    pub groups: Vec<GroupRef>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub id: String,
    pub device: String,
    pub size: i32,
    #[serde(rename = "type")]
    pub kind: String,
    pub state: String,
    pub delete_on_termination: bool,
}

/// System and instance checks; both None unless the instance is running.
#[derive(Debug, Clone, Default)]
pub struct StatusChecks {
    pub system: Option<String>,
    pub instance: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceDetails {
    #[serde(flatten)]
    pub instance: Instance,
    pub system_status: Option<String>,
    pub instance_status: Option<String>,
    pub termination_protection: bool,
    pub user_data: Option<String>,
    pub volumes: Vec<Volume>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Action {
    Start,
    Stop,
    Reboot,
    Terminate,
}

#[derive(Debug, Clone, Serialize)]
pub struct StateChange {
    pub id: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub architecture: String,
    pub root_volume_size: i32,
    #[serde(skip)]
    pub root_device: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Images {
    pub latest: Option<String>,
    pub images: Vec<Image>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceType {
    pub name: String,
    pub vcpus: i32,
    pub memory_mib: i64,
    pub architectures: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyPair {
    pub name: String,
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub fingerprint: String,
    pub created_at: Option<String>,
}

/// `material` is the private key. No `Debug`: it must never reach the logs.
#[derive(Serialize)]
pub struct NewKeyPair {
    pub name: String,
    pub fingerprint: String,
    pub material: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchTemplate {
    pub id: String,
    pub name: String,
    pub default_version: i64,
    pub latest_version: i64,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TemplateVolume {
    pub device: String,
    pub size: Option<i32>,
    #[serde(rename = "type")]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateData {
    pub image_id: Option<String>,
    pub instance_type: Option<String>,
    pub key_name: Option<String>,
    pub subnet_id: Option<String>,
    pub group_ids: Vec<String>,
    pub user_data: Option<String>,
    pub volumes: Vec<TemplateVolume>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateVersion {
    pub version: i64,
    pub description: Option<String>,
    pub is_default: bool,
    pub created_at: Option<String>,
    pub data: TemplateData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateDetails {
    #[serde(flatten)]
    pub template: LaunchTemplate,
    pub versions: Vec<TemplateVersion>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PublicIp {
    /// Follows the subnet's own setting.
    Subnet,
    On,
    Off,
}

#[derive(Debug, Clone)]
pub struct Launch {
    pub name: String,
    pub image_id: String,
    pub instance_type: String,
    pub key_name: String,
    pub subnet_id: String,
    pub group_ids: Vec<String>,
    pub public_ip: PublicIp,
    pub volume_size: Option<i32>,
    pub user_data: String,
    pub count: i32,
}

#[derive(Debug, Clone)]
pub struct TemplateLaunch {
    pub template_id: String,
    pub version: i64,
    pub count: i32,
    pub subnet_id: String,
}
