//! `web/src/server/athena/workgroups.ts`: workgroups with their result files, result cleanup and
//! partition loading.

use std::sync::LazyLock;

use glue::domain::{ObjectRecord, rules::split_s3};
use regex::Regex;
use serde_json::json;
use shared::error::AppError;
use stepfunctions::domain::collate::locale_cmp;

use super::{AthenaUseCases, R};
use crate::{
    domain::{
        PartitionsBody, QueryBody, Started, Workgroup, WorkgroupBody, WorkgroupInput,
        WorkgroupRecord,
    },
    error::{AuditError, athena, no_output_location},
};

/// The files Athena writes for one query: <query id>.csv, .csv.metadata or .txt.
static RESULT_FILE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(^|/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(csv|csv\.metadata|txt)$",
    )
    .expect("a valid pattern")
});

fn refused(e: AppError) -> AuditError {
    AuditError::Refused(e)
}

impl AthenaUseCases {
    /// `objectsOf`: every object of a bucket (up to about 5,000), or None when S3 refuses.
    async fn objects_of(&self, bucket: &str) -> Option<Vec<ObjectRecord>> {
        let files = self.glue.file_store();
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = files.objects(bucket, "", token).await.ok()?;
            out.extend(page);
            token = next;
            if token.is_none() || out.len() >= 5000 {
                return Some(out);
            }
        }
    }

    /// `workgroupOf`: with the result files under its output location.
    async fn workgroup_of(&self, w: WorkgroupRecord) -> Workgroup {
        let output_location = w.output_location.clone().filter(|l| !l.is_empty());
        let mut result_files = None;
        let mut bucket_objects = None;
        if let Some(location) = &output_location
            && let Some((bucket, prefix)) = split_s3(location)
            && let Some(objects) = self.objects_of(&bucket).await
        {
            bucket_objects = Some(objects.len());
            result_files = Some(
                objects
                    .iter()
                    .filter(|o| o.key.starts_with(&prefix) && RESULT_FILE.is_match(&o.key))
                    .count(),
            );
        }
        Workgroup {
            name: w.name,
            state: w.state.unwrap_or_else(|| "ENABLED".to_owned()),
            description: w.description.filter(|d| !d.is_empty()),
            output_location,
            enforce: w.enforce.unwrap_or(false),
            cutoff: w.cutoff,
            engine: w.engine,
            created: glue::domain::rules::iso(w.created_ms),
            result_files,
            bucket_objects,
        }
    }

    /// `listWorkgroups`: primary first, then by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_workgroups(&self) -> R<Vec<Workgroup>> {
        let mut names = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.athena.workgroup_names(token).await.map_err(athena)?;
            names.extend(page);
            token = next;
            if token.is_none() {
                break;
            }
        }
        names.sort_by(|a, b| match (a == "primary", b == "primary") {
            (true, _) => std::cmp::Ordering::Less,
            (_, true) => std::cmp::Ordering::Greater,
            _ => locale_cmp(a, b),
        });
        let mut out = Vec::new();
        for name in names {
            if let Some(w) = self.athena.workgroup(&name).await.map_err(athena)? {
                out.push(self.workgroup_of(w).await);
            }
        }
        Ok(out)
    }

    /// `getWorkgroup`.
    async fn get_workgroup(&self, name: &str) -> R<WorkgroupRecord> {
        Ok(self
            .athena
            .workgroup(name)
            .await
            .map_err(athena)?
            .unwrap_or_else(|| WorkgroupRecord {
                name: name.to_owned(),
                ..WorkgroupRecord::default()
            }))
    }

    /// `putWorkgroup`: creates it, or updates it (`update`).
    #[tracing::instrument(skip(self))]
    pub async fn put_workgroup(&self, b: &WorkgroupBody) -> R<String> {
        let input = WorkgroupInput {
            name: b.name.clone(),
            description: b.description.clone(),
            output_location: (!b.output_location.is_empty()).then(|| b.output_location.clone()),
            enforce: b.enforce,
            cutoff: (b.cutoff_mb != 0).then(|| b.cutoff_mb * 1024 * 1024),
        };
        if b.update {
            self.athena.update_workgroup(&input).await.map_err(athena)?;
        } else {
            self.athena.create_workgroup(&input).await.map_err(athena)?;
        }
        Ok(b.name.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_workgroup(&self, name: &str) -> R<()> {
        if name == "primary" {
            return Err(refused(
                AppError::bad_request(
                    "PRIMARY_WORKGROUP",
                    "The primary workgroup can't be deleted.",
                )
                .with_details(json!({})),
            ));
        }
        self.athena.delete_workgroup(name).await.map_err(athena)
    }

    /// `cleanupResults`: deletes the query result files under a workgroup's output location.
    #[tracing::instrument(skip(self))]
    pub async fn cleanup_results(&self, workgroup: &str) -> R<usize> {
        let w = self.get_workgroup(workgroup).await?;
        let Some(location) = w.output_location.filter(|l| !l.is_empty()) else {
            return Err(no_output_location(format!(
                "Workgroup {workgroup} has no output location, so it has no result files to delete."
            )));
        };
        let Some((bucket, prefix)) = split_s3(&location) else {
            return Ok(0);
        };
        let keys: Vec<String> = self
            .objects_of(&bucket)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|o| o.key)
            .filter(|k| k.starts_with(&prefix) && RESULT_FILE.is_match(k))
            .collect();
        let files = self.glue.file_store();
        for chunk in keys.chunks(1000) {
            files.delete(&bucket, chunk).await?;
        }
        Ok(keys.len())
    }

    /// `loadPartitions`: runs MSCK REPAIR TABLE, which adds the partition folders under the
    /// table's location to the catalog.
    #[tracing::instrument(skip(self))]
    pub async fn load_partitions(&self, b: &PartitionsBody) -> R<Started> {
        let w = self.get_workgroup(&b.workgroup).await?;
        let mut output_location = String::new();
        if w.output_location.as_deref().is_none_or(str::is_empty) {
            let table = self
                .glue
                .catalog_store()
                .table(&b.database, &b.table)
                .await
                .ok()
                .flatten();
            let location = table
                .and_then(|t| t.location)
                .filter(|l| !l.is_empty())
                .and_then(|l| split_s3(&l));
            let Some((bucket, _)) = location else {
                return Err(refused(
                    AppError::not_found(
                        "TABLE_NOT_FOUND",
                        format!("Table {} not found in database {}.", b.table, b.database),
                    )
                    .with_details(json!({})),
                ));
            };
            output_location = format!("s3://{bucket}/athena-results/");
        }
        self.start_query(&QueryBody {
            sql: format!("MSCK REPAIR TABLE `{}`", b.table),
            database: b.database.clone(),
            workgroup: b.workgroup.clone(),
            output_location,
        })
        .await
    }
}
