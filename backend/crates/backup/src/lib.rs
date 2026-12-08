//! AWS Backup (epic 26): vaults with their recovery points and Vault Lock, plans with their rules
//! and resource assignments (what each picks now), backup, restore and copy jobs explained, and
//! the resources a plan can protect. The error type is CloudTrail's.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::BackupUseCases;
pub use http::{BackupState, router};
