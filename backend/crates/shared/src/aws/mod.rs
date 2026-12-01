//! AWS Emulator connection: settings, reloadable SDK clients, health and SDK error mapping.

mod clients;
mod emulator;
mod failure;

pub use clients::{AwsClients, Clients};
pub use emulator::{
    EmulatorFilesError, EmulatorSettings, Health, HealthStatus, check_health, iso_from_millis,
    iso_from_nanos, now_iso,
};
pub use failure::{AwsFailure, aws_failure};
