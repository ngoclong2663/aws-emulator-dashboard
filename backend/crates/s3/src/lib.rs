//! Amazon S3 in the emulator: buckets and objects for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::S3UseCases;
pub use http::{S3State, router};
