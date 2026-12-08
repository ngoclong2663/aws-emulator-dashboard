use async_trait::async_trait;

pub use cloudtrail::ports::out::AccountStore;
pub use glue::ports::out::{Page, R};

use crate::domain::{
    JobRecord, PlanInput, PlanListRecord, PlanRecord, PointRecord, SelectionInput,
    SelectionListRecord, SelectionRecord, VaultRecord,
};

/// AWS Backup. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait BackupStore: Send + Sync + 'static {
    async fn vaults(&self, token: Option<String>) -> R<Page<VaultRecord>>;
    async fn vault(&self, name: &str) -> R<VaultRecord>;
    async fn points(&self, vault: &str, token: Option<String>) -> R<Page<PointRecord>>;
    /// GetBackupVaultAccessPolicy (its error when there is none).
    async fn vault_policy(&self, name: &str) -> R<Option<String>>;
    async fn create_vault(&self, name: &str) -> R<()>;
    async fn delete_vault(&self, name: &str) -> R<()>;
    async fn put_lock(
        &self,
        name: &str,
        min_days: i64,
        max_days: Option<i64>,
        changeable_days: Option<i64>,
    ) -> R<()>;
    async fn delete_lock(&self, name: &str) -> R<()>;
    async fn delete_point(&self, vault: &str, arn: &str) -> R<()>;

    async fn plans(&self, token: Option<String>) -> R<Page<PlanListRecord>>;
    async fn plan(&self, id: &str) -> R<PlanRecord>;
    /// ListBackupSelections (its first page).
    async fn selections(&self, plan_id: &str) -> R<Vec<SelectionListRecord>>;
    async fn selection(&self, plan_id: &str, id: &str) -> R<Option<SelectionRecord>>;
    /// CreateBackupPlan: its ID.
    async fn create_plan(&self, input: &PlanInput) -> R<Option<String>>;
    async fn update_plan(&self, id: &str, input: &PlanInput) -> R<()>;
    async fn delete_plan(&self, id: &str) -> R<()>;
    /// CreateBackupSelection: its ID.
    async fn create_selection(&self, input: &SelectionInput) -> R<Option<String>>;
    async fn delete_selection(&self, plan_id: &str, id: &str) -> R<()>;

    /// One page of ListBackupJobs, ListRestoreJobs or ListCopyJobs.
    async fn jobs(&self, kind: &str, token: Option<String>) -> R<Page<JobRecord>>;
    /// DescribeBackupJob, DescribeRestoreJob or DescribeCopyJob.
    async fn job(&self, kind: &str, id: &str) -> R<JobRecord>;
    async fn start_backup(
        &self,
        vault: &str,
        resource_arn: &str,
        role_arn: &str,
    ) -> R<Option<String>>;
    /// GetRecoveryPointRestoreMetadata: (resource type, metadata).
    async fn restore_metadata(
        &self,
        vault: &str,
        point_arn: &str,
    ) -> R<(Option<String>, Vec<(String, String)>)>;
    async fn start_restore(
        &self,
        point_arn: &str,
        role_arn: &str,
        resource_type: Option<&str>,
        metadata: Vec<(String, String)>,
    ) -> R<Option<String>>;
    async fn start_copy(
        &self,
        point_arn: &str,
        source_vault: &str,
        target_vault_arn: &str,
        role_arn: &str,
    ) -> R<Option<String>>;
}

/// IAM, for a job's role. Any refusal reads as "nothing".
#[async_trait]
pub trait RoleReader: Send + Sync + 'static {
    /// The role's trust policy as IAM returns it (URL-encoded), or None when it can't be read.
    async fn trust(&self, name: &str) -> Option<String>;
    /// The names of its attached managed policies (the first page).
    async fn attached(&self, name: &str) -> Vec<String>;
}

/// The services whose resources AWS Backup protects. Any refusal reads as "nothing".
#[async_trait]
pub trait ResourceReader: Send + Sync + 'static {
    /// Every DynamoDB table name; None when DynamoDB refuses.
    async fn table_names(&self) -> Option<Vec<String>>;
    async fn table_arn(&self, name: &str) -> Option<String>;
    async fn table_tags(&self, arn: &str) -> Vec<(String, String)>;
    async fn bucket_names(&self) -> Vec<String>;
    async fn bucket_tags(&self, bucket: &str) -> Vec<(String, String)>;
    /// EBS volumes: (volume ID, tags).
    async fn volumes(&self) -> Vec<(Option<String>, Vec<(String, String)>)>;
    /// EFS file systems: (ARN, name, ID, tags).
    async fn file_systems(
        &self,
    ) -> Vec<(
        Option<String>,
        Option<String>,
        Option<String>,
        Vec<(String, String)>,
    )>;
}
