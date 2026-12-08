//! Athena (epic 26): queries with what they scanned, what they would cost on AWS and why they
//! failed, workgroups with their result files, saved queries, partition loading and result
//! cleanup. Tables come from the Glue Data Catalog (the `glue` crate). The error type is
//! CloudTrail's.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::AthenaUseCases;
pub use http::{AthenaState, router};
