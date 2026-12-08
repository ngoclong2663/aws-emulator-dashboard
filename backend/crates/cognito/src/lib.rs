//! Cognito (epic 24): user pools with their clients, users, groups, triggers, domain and resource
//! servers; signing in as an app would; identity pools and the credentials they give.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::CognitoUseCases;
pub use http::{CognitoState, router};
