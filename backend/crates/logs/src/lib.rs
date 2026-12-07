//! CloudWatch Logs in the emulator: log groups with their metric filters, subscription filters
//! and streams, a stream's events, searches with a filter pattern, Logs Insights queries, and
//! changing metric filters and retention.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::LogsUseCases;
pub use http::{LogsState, router};
