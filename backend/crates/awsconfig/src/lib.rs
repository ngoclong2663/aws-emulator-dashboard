//! AWS Config (epic 25): the recorder and its delivery channel, managed rules with each resource's
//! result and why, and recorded resources with their configuration history. Its bucket policy
//! checks and error type come from the `cloudtrail` crate.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::ConfigUseCases;
pub use http::{ConfigState, router};
