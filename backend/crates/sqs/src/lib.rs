//! Amazon SQS in the emulator: queues, messages and dead-letter redrive for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::SqsUseCases;
pub use http::{SqsState, router};
