//! Auto Scaling in the emulator: groups with their instances, policies (and the alarms that run
//! them), schedules, lifecycle hooks, warm pools, refreshes and activities, why a group has its
//! capacity, and the actions that change it.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::AutoScalingUseCases;
pub use http::{AutoScalingState, router};
