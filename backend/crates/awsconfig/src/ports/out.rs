use async_trait::async_trait;

pub use cloudtrail::ports::out::{AccountStore, BucketStore, R};

use crate::domain::{
    ChannelRecord, EvaluationRecord, EvaluationStatus, ItemRecord, PasswordPolicy, RecorderRecord,
    RecorderStatusRecord, RuleInput, RuleRecord, Tag,
};

/// A page of a list, and the next page's token.
pub type Page<T> = (Vec<T>, Option<String>);

/// AWS Config. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait ConfigStore: Send + Sync + 'static {
    async fn recorders(&self) -> R<Vec<RecorderRecord>>;
    async fn recorder_statuses(&self) -> R<Vec<RecorderStatusRecord>>;
    async fn channels(&self) -> R<Vec<ChannelRecord>>;
    /// The types GetDiscoveredResourceCounts names.
    async fn discovered_types(&self) -> R<Vec<String>>;
    /// One page of ListDiscoveredResources: (resource ID, resource name).
    async fn discovered(
        &self,
        kind: &str,
        token: Option<String>,
    ) -> R<Page<(String, Option<String>)>>;
    /// One page of DescribeConfigRules, of these names or of all.
    async fn rules(&self, names: Option<&[String]>, token: Option<String>) -> R<Page<RuleRecord>>;
    /// DescribeComplianceByConfigRule: (rule name, compliance type).
    async fn compliance_by_rule(&self, names: &[String]) -> R<Vec<(String, Option<String>)>>;
    async fn evaluation_status(&self, names: &[String]) -> R<Vec<EvaluationStatus>>;
    /// One page (up to 100) of GetComplianceDetailsByConfigRule.
    async fn rule_results(
        &self,
        name: &str,
        types: Option<&[String]>,
        token: Option<String>,
    ) -> R<Page<EvaluationRecord>>;
    async fn rule_tags(&self, arn: &str) -> R<Vec<Tag>>;
    /// One page of DescribeComplianceByResource: (resource ID, compliance type).
    async fn compliance_by_resource(
        &self,
        kind: &str,
        token: Option<String>,
    ) -> R<Page<(String, String)>>;
    /// One page (up to 100) of GetResourceConfigHistory.
    async fn history(&self, kind: &str, id: &str, token: Option<String>) -> R<Page<ItemRecord>>;
    /// GetComplianceDetailsByResource (its first page).
    async fn resource_results(&self, kind: &str, id: &str) -> R<Vec<EvaluationRecord>>;

    /// PutConfigurationRecorder: every supported type, without global ones.
    async fn put_recorder(&self, name: &str, role_arn: &str) -> R<()>;
    async fn put_channel(&self, name: &str, bucket: &str, prefix: Option<&str>) -> R<()>;
    async fn set_recording(&self, name: &str, on: bool) -> R<()>;
    async fn put_rule(&self, input: &RuleInput) -> R<()>;
    async fn delete_rule(&self, name: &str) -> R<()>;
    async fn evaluate(&self, names: &[String]) -> R<()>;
}

/// The settings a managed rule's result is explained with, read from S3, SQS and IAM.
#[async_trait]
pub trait SettingsReader: Send + Sync + 'static {
    /// The bucket's versioning status (None: never turned on).
    async fn versioning(&self, bucket: &str) -> R<Option<String>>;
    /// The algorithm of the bucket's first default encryption rule.
    async fn encryption(&self, bucket: &str) -> R<Option<String>>;
    async fn bucket_tags(&self, bucket: &str) -> R<Vec<(String, String)>>;
    /// A queue's tags, by its URL or name.
    async fn queue_tags(&self, id: &str) -> R<Vec<(String, String)>>;
    async fn password_policy(&self) -> R<Option<PasswordPolicy>>;
    /// The role's trust policy, as IAM returns it (URL-encoded).
    async fn role_trust(&self, name: &str) -> R<Option<String>>;
}
