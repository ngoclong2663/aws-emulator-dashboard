//! Amazon RDS in the emulator: databases, clusters, snapshots and their groups.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::RdsUseCases;
pub use http::{RdsState, router};
