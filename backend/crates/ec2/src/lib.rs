//! Amazon EC2 in the emulator: instances, launching, key pairs and launch templates for the console.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::Ec2UseCases;
pub use http::{Ec2State, router};
