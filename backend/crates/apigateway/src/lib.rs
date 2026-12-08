//! API Gateway (epic 23): HTTP APIs (version 2), REST APIs (version 1), API keys and usage
//! plans, and a request sent to an API with the reasons for its answer.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::ApiGatewayUseCases;
pub use http::{ApiGatewayState, router};
