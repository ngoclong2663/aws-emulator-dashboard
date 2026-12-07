//! KMS in the emulator: customer and AWS managed keys, encrypting, decrypting and data keys, what
//! uses a key, and a customer managed key's state, rotation and deletion.

pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::KmsUseCases;
pub use http::{KmsState, router};
