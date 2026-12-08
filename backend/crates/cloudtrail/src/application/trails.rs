use futures::future::try_join_all;
use shared::{aws::iso_from_millis, error::AppError};
use stepfunctions::domain::{
    collate::locale_cmp,
    json::{parse, pretty},
};

use super::{CloudTrailUseCases, R};
use crate::{
    domain::{
        Trail, TrailFile, TrailStatus, TrailSummary,
        policy::{Deliverer, check_policy, delivery_path, needed_policy_text, needs_of},
        trails::{
            FILES_SHOWN, TrailFacts, newest_logs, records_of, selectors_of, summary_of,
            trail_checks,
        },
    },
    error::{AuditError, trail},
};

impl CloudTrailUseCases {
    async fn status_of(&self, name: &str) -> R<TrailStatus> {
        self.trails.status(name).await.map_err(trail)
    }

    /// `listTrails`: every trail with its status, by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_trails(&self) -> R<Vec<TrailSummary>> {
        let trails = self.trails.trails(None).await.map_err(trail)?;
        let statuses = futures::future::join_all(trails.iter().map(|t| {
            let id = t.arn.clone().or_else(|| t.name.clone()).unwrap_or_default();
            async move { self.status_of(&id).await.ok() }
        }))
        .await;
        let mut out: Vec<TrailSummary> = trails
            .iter()
            .zip(statuses.iter())
            .map(|(t, s)| summary_of(t, s.as_ref()))
            .collect();
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// `bucketPolicy`: whether the bucket exists, and its policy.
    async fn bucket_policy(&self, bucket: &str) -> R<(bool, Option<String>)> {
        if let Err(e) = self.buckets.head(bucket).await {
            if matches!(e.code(), "NotFound" | "NoSuchBucket") {
                return Ok((false, None));
            }
            return Err(e);
        }
        match self.buckets.policy(bucket).await {
            Ok(p) => Ok((true, p)),
            Err(e) if e.code() == "NoSuchBucketPolicy" => Ok((true, None)),
            Err(e) => Err(e),
        }
    }

    /// `filesOf`: how many objects the bucket holds, and the newest files under the trail's path.
    async fn files_of(&self, bucket: &str, path: &str) -> R<(usize, Vec<TrailFile>)> {
        let objects = self.buckets.objects(bucket).await?;
        let logs = newest_logs(&objects, path);
        let files = try_join_all(logs.iter().take(FILES_SHOWN).map(|o| async move {
            let key = o.key.clone().unwrap_or_default();
            let body = self.buckets.object(bucket, &key).await?;
            Ok::<_, AuditError>(TrailFile {
                key,
                size: o.size.unwrap_or_default(),
                modified: o.modified_ms.map(iso_from_millis),
                records: records_of(&body),
            })
        }))
        .await?;
        Ok((objects.len(), files))
    }

    /// `getTrail`: the trail, its status, events and files, and why it delivers or doesn't.
    #[tracing::instrument(skip(self))]
    pub async fn get_trail(&self, name: &str) -> R<Trail> {
        let names = [name.to_owned()];
        let found = self.trails.trails(Some(&names)).await.map_err(trail)?;
        let t = found
            .into_iter()
            .find(|x| x.name.as_deref() == Some(name) || x.arn.as_deref() == Some(name))
            .ok_or_else(|| {
                AuditError::Refused(AppError::not_found(
                    "TRAIL_NOT_FOUND",
                    "The trail does not exist",
                ))
            })?;
        let arn = t.arn.clone().unwrap_or_else(|| name.to_owned());
        let (status, selectors, tags, account) = tokio::try_join!(
            self.status_of(&arn),
            async { self.trails.selectors(&arn).await.map_err(trail) },
            async { Ok(self.trails.tags(&arn).await.ok()) },
            self.account.account(),
        )?;
        let bucket = t.bucket.clone().unwrap_or_default();
        let prefix = t.prefix.clone().unwrap_or_default();
        let (exists, policy) = self.bucket_policy(&bucket).await?;
        let needs = needs_of(Deliverer::CloudTrail, &bucket, &prefix, &account);
        let results = check_policy(policy.as_deref(), Deliverer::CloudTrail, &needs);
        let policy_ok = exists && results.iter().all(|r| r.allowed && !r.denied);
        let path = format!(
            "{}CloudTrail/",
            delivery_path(Deliverer::CloudTrail, &prefix, &account)
        );
        let (count, files) = if exists {
            self.files_of(&bucket, &path).await?
        } else {
            (0, vec![])
        };
        let sels = selectors_of(&selectors);
        let summary = summary_of(&t, Some(&status));
        let validation = t.validation.unwrap_or_default();
        let (checks, verdict) = trail_checks(&TrailFacts {
            summary: &summary,
            status: &status,
            bucket_exists: exists,
            results: &results,
            policy_ok,
            selectors: &sels,
            validation,
            object_count: count,
        });
        let policy = match policy.filter(|p| !p.is_empty()) {
            Some(p) => {
                Some(pretty(&parse(&p).map_err(|e| {
                    AuditError::Refused(AppError::internal(anyhow_like(e)))
                })?))
            }
            None => None,
        };
        Ok(Trail {
            validation,
            global_events: t.global_events.unwrap_or_default(),
            latest_delivery_attempt: status
                .latest_delivery_attempt
                .clone()
                .filter(|a| !a.is_empty()),
            start_time: status.start_ms.map(iso_from_millis),
            stop_time: status.stop_ms.map(iso_from_millis),
            advanced_selectors: (!selectors.advanced.is_empty())
                .then(|| pretty(&serde_json::Value::Array(selectors.advanced.clone()))),
            selectors: sels,
            verdict,
            checks,
            bucket_exists: exists,
            policy,
            needed_policy: needed_policy_text(Deliverer::CloudTrail, &needs),
            policy_ok,
            object_count: count,
            files,
            tags: tags.unwrap_or_default(),
            summary,
        })
    }
}

/// A bucket policy that isn't JSON: JSON.parse throws, and the console answers a server error.
fn anyhow_like(message: String) -> std::io::Error {
    std::io::Error::other(message)
}
