//! Cognito use cases, all methods on [`CognitoUseCases`].

use std::sync::Arc;

use crate::{
    error::CognitoError,
    ports::out::{FunctionStore, IdentityStore, KeyFetcher, RoleStore, UserPoolStore},
};

mod identity;
mod pools;
mod signin;
mod writes;

type R<T> = Result<T, CognitoError>;

#[derive(Clone)]
pub struct CognitoUseCases {
    pools: Arc<dyn UserPoolStore>,
    identity: Arc<dyn IdentityStore>,
    roles: Arc<dyn RoleStore>,
    functions: Arc<dyn FunctionStore>,
    keys: Arc<dyn KeyFetcher>,
    /// The emulator's endpoint (`https://127.0.0.1:<port>`): the issuer of its tokens.
    endpoint: String,
    region: String,
}

pub struct Ports {
    pub pools: Arc<dyn UserPoolStore>,
    pub identity: Arc<dyn IdentityStore>,
    pub roles: Arc<dyn RoleStore>,
    pub functions: Arc<dyn FunctionStore>,
    pub keys: Arc<dyn KeyFetcher>,
}

impl CognitoUseCases {
    pub fn new(ports: Ports, endpoint: String, region: String) -> Self {
        Self {
            pools: ports.pools,
            identity: ports.identity,
            roles: ports.roles,
            functions: ports.functions,
            keys: ports.keys,
            endpoint,
            region,
        }
    }
}

pub(crate) fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}
