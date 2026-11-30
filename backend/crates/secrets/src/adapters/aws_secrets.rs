use async_trait::async_trait;
use aws_sdk_secretsmanager::{primitives::DateTime, types::Tag as AwsTag};
use aws_smithy_types::base64;
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{Deletion, NewSecret, Secret, SecretValue, SecretVersion, Tag},
    error::SecretsError,
    ports::out::SecretStore,
};

/// [`SecretStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsSecretStore {
    aws: AwsClients,
}

impl AwsSecretStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn client(&self) -> Result<aws_sdk_secretsmanager::Client, SecretsError> {
        Ok(self.aws.get().await?.secrets)
    }
}

fn millis(date: Option<&DateTime>) -> Option<i64> {
    date.and_then(|d| d.to_millis().ok())
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

fn from_aws_tags(tags: &[AwsTag]) -> Vec<Tag> {
    tags.iter()
        .map(|t| Tag {
            key: t.key().unwrap_or_default().to_owned(),
            value: t.value().unwrap_or_default().to_owned(),
        })
        .collect()
}

fn to_aws_tags(tags: &[Tag]) -> Vec<AwsTag> {
    tags.iter()
        .map(|t| AwsTag::builder().key(&t.key).value(&t.value).build())
        .collect()
}

fn sorted(stages: &[String]) -> Vec<String> {
    let mut stages = stages.to_vec();
    stages.sort();
    stages
}

#[async_trait]
impl SecretStore for AwsSecretStore {
    async fn list(&self, include_deleted: bool) -> Result<Vec<Secret>, SecretsError> {
        let client = self.client().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = client
                .list_secrets()
                .include_planned_deletion(include_deleted)
                .max_results(100)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(page.secret_list().iter().map(|s| Secret {
                name: s.name().unwrap_or_default().to_owned(),
                arn: s.arn().unwrap_or_default().to_owned(),
                description: text(s.description()),
                created_millis: millis(s.created_date()),
                last_changed_millis: millis(s.last_changed_date()),
                last_accessed_millis: millis(s.last_accessed_date()),
                deleted_millis: millis(s.deleted_date()),
                tags: from_aws_tags(s.tags()),
                rotation_enabled: s.rotation_enabled().unwrap_or(false),
            }));
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn describe(&self, id: &str) -> Result<Secret, SecretsError> {
        let s = self
            .client()
            .await?
            .describe_secret()
            .secret_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(Secret {
            name: s.name().unwrap_or_default().to_owned(),
            arn: s.arn().unwrap_or_default().to_owned(),
            description: text(s.description()),
            created_millis: millis(s.created_date()),
            last_changed_millis: millis(s.last_changed_date()),
            last_accessed_millis: millis(s.last_accessed_date()),
            deleted_millis: millis(s.deleted_date()),
            tags: from_aws_tags(s.tags()),
            rotation_enabled: s.rotation_enabled().unwrap_or(false),
        })
    }

    async fn create(&self, secret: NewSecret) -> Result<(String, String), SecretsError> {
        let tags = Some(to_aws_tags(&secret.tags)).filter(|t| !t.is_empty());
        let out = self
            .client()
            .await?
            .create_secret()
            .name(&secret.name)
            .set_description(secret.description)
            .secret_string(secret.value)
            .set_tags(tags)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((
            out.name().unwrap_or(&secret.name).to_owned(),
            out.arn().unwrap_or_default().to_owned(),
        ))
    }

    async fn set_description(&self, id: &str, description: &str) -> Result<(), SecretsError> {
        self.client()
            .await?
            .update_secret()
            .secret_id(id)
            .description(description)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn tag(&self, id: &str, tags: &[Tag]) -> Result<(), SecretsError> {
        self.client()
            .await?
            .tag_resource()
            .secret_id(id)
            .set_tags(Some(to_aws_tags(tags)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn untag(&self, id: &str, keys: &[String]) -> Result<(), SecretsError> {
        self.client()
            .await?
            .untag_resource()
            .secret_id(id)
            .set_tag_keys(Some(keys.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete(&self, id: &str, deletion: Deletion) -> Result<Option<i64>, SecretsError> {
        let request = self.client().await?.delete_secret().secret_id(id);
        let request = match deletion {
            Deletion::RecoveryWindow { days } => request.recovery_window_in_days(days),
            Deletion::Force => request.force_delete_without_recovery(true),
        };
        let out = request.send().await.map_err(aws_failure)?;
        Ok(millis(out.deletion_date()))
    }

    async fn restore(&self, id: &str) -> Result<(), SecretsError> {
        self.client()
            .await?
            .restore_secret()
            .secret_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn value(&self, id: &str, stage: &str) -> Result<SecretValue, SecretsError> {
        let out = self
            .client()
            .await?
            .get_secret_value()
            .secret_id(id)
            .version_stage(stage)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(SecretValue {
            version_id: out.version_id().unwrap_or_default().to_owned(),
            stages: sorted(out.version_stages()),
            created_millis: millis(out.created_date()),
            value: out.secret_string().map(str::to_owned),
            binary: out.secret_binary().map(base64::encode),
        })
    }

    async fn put_value(
        &self,
        id: &str,
        value: String,
    ) -> Result<(String, Vec<String>), SecretsError> {
        let out = self
            .client()
            .await?
            .put_secret_value()
            .secret_id(id)
            .secret_string(value)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((
            out.version_id().unwrap_or_default().to_owned(),
            sorted(out.version_stages()),
        ))
    }

    async fn versions(&self, id: &str) -> Result<Vec<SecretVersion>, SecretsError> {
        let client = self.client().await?;
        let mut versions = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = client
                .list_secret_version_ids()
                .secret_id(id)
                .include_deprecated(true)
                .max_results(100)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            versions.extend(page.versions().iter().map(|v| SecretVersion {
                id: v.version_id().unwrap_or_default().to_owned(),
                stages: sorted(v.version_stages()),
                created_millis: millis(v.created_date()),
            }));
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(versions);
            }
        }
    }

    async fn random_password(
        &self,
        length: i64,
        exclude_punctuation: bool,
    ) -> Result<String, SecretsError> {
        let out = self
            .client()
            .await?
            .get_random_password()
            .password_length(length)
            .exclude_punctuation(exclude_punctuation)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.random_password().unwrap_or_default().to_owned())
    }
}
