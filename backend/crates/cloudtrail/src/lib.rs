//! CloudTrail (epic 25): the event history with who made each call and why it was refused, trails
//! with their files and why one delivers nothing, and the bucket policies CloudTrail and AWS Config
//! need (shared with the `awsconfig` crate).

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::CloudTrailUseCases;
pub use http::{CloudTrailState, router};
