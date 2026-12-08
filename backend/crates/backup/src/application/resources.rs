//! `web/src/server/backup/resources.ts`: the resources AWS Backup can protect, read from their own
//! services (the emulator's ListProtectedResources is NotImplemented).

use super::{BackupUseCases, R};
use crate::domain::{
    Resource,
    rules::{resource, tags_of},
};

impl BackupUseCases {
    /// `listResources`: DynamoDB tables, S3 buckets, EBS volumes, EFS file systems.
    #[tracing::instrument(skip(self))]
    pub async fn list_resources(&self) -> R<Vec<Resource>> {
        let mut out = Vec::new();
        for name in self.resources.table_names().await.unwrap_or_default() {
            let Some(arn) = self.resources.table_arn(&name).await else {
                continue;
            };
            let tags = tags_of(&self.resources.table_tags(&arn).await);
            out.push(resource(arn, "DynamoDB", name, tags));
        }
        for name in self.resources.bucket_names().await {
            let tags = tags_of(&self.resources.bucket_tags(&name).await);
            out.push(resource(format!("arn:aws:s3:::{name}"), "S3", name, tags));
        }
        let volumes = self.resources.volumes().await;
        let account = if volumes.is_empty() {
            String::new()
        } else {
            self.account.account().await?
        };
        for (id, list) in volumes {
            let tags = tags_of(&list);
            let id = id.unwrap_or_default();
            let name = tags
                .get("Name")
                .and_then(|v| v.as_str())
                .filter(|n| !n.is_empty())
                .map_or_else(|| id.clone(), str::to_owned);
            out.push(resource(
                format!("arn:aws:ec2:{}:{account}:volume/{id}", self.region),
                "EBS",
                name,
                tags,
            ));
        }
        for (arn, name, id, list) in self.resources.file_systems().await {
            let name = name.filter(|n| !n.is_empty()).or(id).unwrap_or_default();
            out.push(resource(
                arn.unwrap_or_default(),
                "EFS",
                name,
                tags_of(&list),
            ));
        }
        Ok(out)
    }
}
