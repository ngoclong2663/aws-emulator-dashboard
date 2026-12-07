//! CloudWatch in the emulator: metrics and their datapoints, metric and composite alarms with how
//! each decides and whether its notifications arrive, and dashboards.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::CloudWatchUseCases;
pub use http::{CloudWatchState, router};
