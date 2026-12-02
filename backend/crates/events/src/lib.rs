//! EventBridge and its Scheduler in the emulator: buses, rules, archives and schedules, read only,
//! and sending an event.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::EventsUseCases;
pub use http::{EventsState, router, scheduler_router};
