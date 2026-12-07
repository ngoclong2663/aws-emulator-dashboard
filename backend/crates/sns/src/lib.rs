//! SNS in the emulator: topics and their subscriptions, whether each subscription can be
//! delivered to, publishing, and changing or removing a subscription.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::SnsUseCases;
pub use http::{SnsState, router};
