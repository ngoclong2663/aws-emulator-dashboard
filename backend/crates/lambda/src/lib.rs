//! Lambda in the emulator: functions with their triggers, deploying a zip, calling a function and
//! reading its log.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::LambdaUseCases;
pub use http::{LambdaState, router};
