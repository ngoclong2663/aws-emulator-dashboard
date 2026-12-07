//! CloudFront in the emulator: distributions with their origins, behaviours and restrictions, a
//! request through a distribution with why it answered as it did, invalidations and functions.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::CloudFrontUseCases;
pub use http::{CloudFrontState, router};
