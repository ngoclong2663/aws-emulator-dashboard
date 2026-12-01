//! Request DTOs. Responses are the domain's read models.
//! Bodies are lenient (text and defaults): the domain's checks name the wrong field.

use serde::Deserialize;
use shared::extract::Flag;
use validator::Validate;

use crate::domain::{Changes, NewInstance, Restore};

/// AWS stores identifiers in lower case. The emulator does so for databases only.
pub fn lowered(id: &str) -> String {
    id.trim().to_lowercase()
}

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct VpcQuery {
    #[validate(length(min = 1, message = "Not a VPC ID"))]
    pub vpc: Option<String>,
}

#[derive(Deserialize, Validate)]
pub struct FileQuery {
    #[serde(default)]
    pub file: String,
}

#[derive(Deserialize, Validate)]
pub struct IdQuery {
    #[serde(default)]
    pub id: String,
}

#[derive(Deserialize, Validate)]
pub struct OptionsQuery {
    #[serde(default)]
    pub engine: String,
    pub version: Option<String>,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct DeleteQuery {
    pub final_snapshot: Option<String>,
    #[serde(default)]
    pub skip_final_snapshot: Flag,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateDatabaseRequest {
    pub id: String,
    pub engine: String,
    pub engine_version: String,
    pub instance_class: String,
    pub storage: f64,
    pub storage_type: String,
    pub username: String,
    pub database_name: String,
    pub subnet_group: String,
    pub security_group_ids: Vec<String>,
    pub multi_az: bool,
    pub backup_days: f64,
    pub deletion_protection: bool,
}

impl Default for CreateDatabaseRequest {
    fn default() -> Self {
        Self {
            id: String::new(),
            engine: String::new(),
            engine_version: String::new(),
            instance_class: String::new(),
            storage: 0.0,
            storage_type: "gp3".into(),
            username: String::new(),
            database_name: String::new(),
            subnet_group: String::new(),
            security_group_ids: vec![],
            multi_az: false,
            backup_days: 1.0,
            deletion_protection: false,
        }
    }
}

impl From<CreateDatabaseRequest> for NewInstance {
    fn from(r: CreateDatabaseRequest) -> Self {
        Self {
            id: lowered(&r.id),
            engine: r.engine,
            engine_version: r.engine_version,
            instance_class: r.instance_class,
            storage: r.storage,
            storage_type: r.storage_type,
            username: r.username,
            database_name: r.database_name,
            subnet_group: r.subnet_group,
            security_group_ids: r.security_group_ids,
            multi_az: r.multi_az,
            backup_days: r.backup_days,
            deletion_protection: r.deletion_protection,
        }
    }
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModifyRequest {
    pub instance_class: Option<String>,
    pub storage: Option<f64>,
    pub deletion_protection: Option<bool>,
    pub apply_now: bool,
}

impl From<ModifyRequest> for Changes {
    fn from(r: ModifyRequest) -> Self {
        Self {
            instance_class: r.instance_class,
            storage: r.storage,
            deletion_protection: r.deletion_protection,
            apply_now: r.apply_now,
        }
    }
}

#[derive(Deserialize, Validate, Default)]
#[serde(default)]
pub struct ActionRequest {
    pub action: String,
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateSnapshotRequest {
    pub database_id: String,
    pub id: String,
}

#[derive(Deserialize, Validate, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RestoreRequest {
    pub snapshot_id: String,
    pub id: String,
    pub instance_class: String,
    pub subnet_group: String,
    pub security_group_ids: Vec<String>,
    pub deletion_protection: bool,
}

impl From<RestoreRequest> for Restore {
    fn from(r: RestoreRequest) -> Self {
        Self {
            snapshot_id: r.snapshot_id,
            id: lowered(&r.id),
            instance_class: r.instance_class,
            subnet_group: r.subnet_group,
            security_group_ids: r.security_group_ids,
            deletion_protection: r.deletion_protection,
        }
    }
}
