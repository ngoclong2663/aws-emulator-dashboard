//! AWS IAM in the emulator: users, roles, policies and access keys for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::IamUseCases;
pub use http::{IamState, router};
