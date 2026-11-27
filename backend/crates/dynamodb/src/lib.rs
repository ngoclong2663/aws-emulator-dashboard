//! Amazon DynamoDB in the emulator: tables and items for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::DynamoDbUseCases;
pub use http::{DynamoDbState, router};
