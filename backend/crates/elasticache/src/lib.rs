//! Amazon ElastiCache in the emulator: caches, snapshots, their groups and users. Read only.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::ElastiCacheUseCases;
pub use http::{ElastiCacheState, router};
