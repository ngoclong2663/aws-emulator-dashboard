//! Resources by tag: every resource in the emulator with a tag, across services.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::TagsUseCases;
pub use http::{TagsState, cost_router, router};
