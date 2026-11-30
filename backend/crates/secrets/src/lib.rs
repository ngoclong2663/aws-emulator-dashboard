//! AWS Secrets Manager in the emulator: secrets, versions and recovery for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::SecretsUseCases;
pub use http::{SecretsState, router};
