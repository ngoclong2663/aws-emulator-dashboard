//! The Glue Data Catalog (epic 26): databases and tables, each table explained (its files, format,
//! header, partitions and the bucket's object count), with the statement that would create it
//! again. Athena (the `athena` crate) reads its tables through this crate. The error type is
//! CloudTrail's.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::GlueUseCases;
pub use http::{GlueState, router};
