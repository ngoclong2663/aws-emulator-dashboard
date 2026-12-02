use std::collections::BTreeMap;

use async_trait::async_trait;

use crate::{
    domain::{
        Code, FunctionSummary, FunctionUrl, InvokeResult, LogEvent, Mapping, NewFunction,
        RawFunction,
    },
    error::LambdaError,
};

type R<T> = Result<T, LambdaError>;

/// What the module needs from Lambda, CloudWatch Logs, EventBridge, IAM and S3. Lists are unsorted.
#[async_trait]
pub trait FunctionStore: Send + Sync + 'static {
    async fn functions(&self) -> R<Vec<FunctionSummary>>;
    async fn function(&self, name: &str) -> R<RawFunction>;
    async fn environment(&self, name: &str) -> R<BTreeMap<String, String>>;
    /// Of one function, or of one source.
    async fn mappings(&self, function: Option<&str>, source: Option<&str>) -> R<Vec<Mapping>>;
    /// None: the function has no policy, so nothing else may call it.
    async fn policy(&self, name: &str) -> R<Option<String>>;
    async fn urls(&self, name: &str) -> R<Vec<FunctionUrl>>;
    async fn buses(&self) -> R<Vec<String>>;
    async fn rules_targeting(&self, bus: &str, arn: &str) -> R<Vec<String>>;
    /// The latest stream's events, or None when the group doesn't exist.
    async fn log(&self, group: &str) -> R<Option<Vec<LogEvent>>>;
    /// The role's trust policy, or None when there is no such role.
    async fn role_trust(&self, role_name: &str) -> R<Option<String>>;
    /// None: no such object.
    async fn object_size(&self, bucket: &str, key: &str) -> R<Option<i64>>;
    async fn object_tail(&self, bucket: &str, key: &str, bytes: i64) -> R<Vec<u8>>;
    async fn create(&self, function: &NewFunction, code: Code) -> R<FunctionSummary>;
    async fn update_code(&self, name: &str, code: Code) -> R<FunctionSummary>;
    async fn invoke(&self, name: &str, payload: Vec<u8>) -> R<InvokeResult>;
    async fn delete(&self, name: &str) -> R<()>;
}
