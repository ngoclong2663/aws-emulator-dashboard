//! `web/src/server/config/reasons.ts`: what decided a managed rule's result for one resource,
//! read from the resource itself. Config's results carry no annotation in the emulator, so the
//! console reads the setting.

use super::{ConfigUseCases, R};
use crate::domain::rules::{name_of, password_reason, tags_reason};

impl ConfigUseCases {
    async fn bucket_tags(&self, bucket: &str) -> R<Vec<(String, String)>> {
        match self.settings.bucket_tags(bucket).await {
            Err(e) if e.code() == "NoSuchTagSet" => Ok(vec![]),
            other => other,
        }
    }

    async fn password_text(&self, params: &[(String, String)]) -> R<String> {
        match self.settings.password_policy().await {
            Ok(p) => Ok(password_reason(p.as_ref(), params)),
            Err(e) if matches!(e.code(), "NoSuchEntity" | "NoSuchEntityException") => {
                Ok("The account has no password policy.".into())
            }
            Err(e) => Err(e),
        }
    }

    async fn try_reason(
        &self,
        identifier: &str,
        kind: &str,
        id: &str,
        params: &[(String, String)],
    ) -> R<Option<String>> {
        let bucket = kind == "AWS::S3::Bucket";
        if identifier == "S3_BUCKET_VERSIONING_ENABLED" && bucket {
            let text = match self.settings.versioning(id).await?.as_deref() {
                Some("Enabled") => "Versioning is on.",
                Some("Suspended") => "Versioning is suspended: new objects keep no old versions.",
                _ => "Versioning was never turned on.",
            };
            return Ok(Some(text.into()));
        }
        if identifier == "S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED" && bucket {
            let text = match self.settings.encryption(id).await {
                Ok(Some(algo)) => format!(
                    "Default encryption: {}.",
                    if algo == "AES256" {
                        "SSE-S3 (AES256)"
                    } else {
                        &algo
                    }
                ),
                Ok(None) => "No default encryption.".into(),
                Err(e) if e.code() == "ServerSideEncryptionConfigurationNotFoundError" => {
                    "No default encryption.".into()
                }
                Err(e) => return Err(e),
            };
            return Ok(Some(text));
        }
        if identifier == "REQUIRED_TAGS" {
            if bucket {
                return Ok(Some(tags_reason(&self.bucket_tags(id).await?, params)));
            }
            if kind == "AWS::SQS::Queue" {
                return Ok(Some(tags_reason(
                    &self.settings.queue_tags(id).await?,
                    params,
                )));
            }
        }
        if identifier == "IAM_PASSWORD_POLICY" {
            return Ok(Some(self.password_text(params).await?));
        }
        Ok(None)
    }

    /// `reasonOf`: why the rule decided as it did for this resource; None when the console can't
    /// say for this rule.
    pub(super) async fn reason_of(
        &self,
        identifier: &str,
        kind: &str,
        id: &str,
        params: &[(String, String)],
    ) -> Option<String> {
        match self.try_reason(identifier, kind, id, params).await {
            Ok(reason) => reason,
            Err(_) => Some(format!(
                "The console couldn't read {} to say why.",
                name_of(kind, id)
            )),
        }
    }
}
