//! Amazon VPC in the emulator: topology, creation and ordered deletion for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::VpcUseCases;
pub use http::{VpcState, router};
