//! Route 53 in the emulator: hosted zones and their records, health checks, and what AWS would
//! answer for a name under each routing policy.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::Route53UseCases;
pub use http::{Route53State, router};
