//! Kinesis Data Streams in the emulator: streams with their shards, consumers and Lambda
//! mappings, putting and reading records, and a provisioned stream's shard count and retention.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::KinesisUseCases;
pub use http::{KinesisState, router};
