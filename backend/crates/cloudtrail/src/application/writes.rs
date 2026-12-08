use serde_json::json;
use shared::error::AppError;

use super::{CloudTrailUseCases, R};
use crate::{
    domain::{
        BucketPolicyBody, PolicyResult, SelectorsBody, TrailBody, TrailInput,
        policy::{Deliverer, merge_policy, needed_policy_text, needs_of},
    },
    error::{AuditError, trail},
    ports::out::AccountStore,
};

/// `withPolicyDetails`: a refused bucket policy comes back with the statements the service needs.
pub async fn with_policy_details(
    err: AuditError,
    service: Deliverer,
    bucket: &str,
    prefix: &str,
    account: &dyn AccountStore,
) -> AuditError {
    if err.refused_code() != Some("BUCKET_POLICY_MISSING") {
        return err;
    }
    let account = match account.account().await {
        Ok(a) => a,
        Err(e) => return e,
    };
    let needed = needed_policy_text(service, &needs_of(service, bucket, prefix, &account));
    AuditError::Refused(
        AppError::bad_request("BUCKET_POLICY_MISSING", err.message()).with_details(json!({
            "bucket": bucket,
            "service": service.as_str(),
            "needed": needed,
        })),
    )
}

impl CloudTrailUseCases {
    /// `putTrail`: create (and start logging) or update a trail. (name, arn).
    #[tracing::instrument(skip(self))]
    pub async fn put_trail(&self, b: &TrailBody) -> R<(String, String)> {
        let mut input = TrailInput {
            name: b.name.clone(),
            bucket: b.bucket.clone(),
            prefix: (!b.prefix.is_empty()).then(|| b.prefix.clone()),
            multi_region: b.multi_region,
            validation: b.validation,
        };
        let done = if b.update {
            input.prefix = Some(b.prefix.clone());
            self.trails.update(&input).await
        } else {
            self.trails.create(&input).await
        };
        let arn = match done.map_err(trail) {
            Ok(arn) => arn.unwrap_or_default(),
            Err(e) => {
                return Err(with_policy_details(
                    e,
                    Deliverer::CloudTrail,
                    &b.bucket,
                    &b.prefix,
                    self.account.as_ref(),
                )
                .await);
            }
        };
        if !b.update && b.logging {
            let id = if arn.is_empty() { &b.name } else { &arn };
            self.trails.set_logging(id, true).await.map_err(trail)?;
        }
        Ok((b.name.clone(), arn))
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_trail(&self, name: &str) -> R<()> {
        self.trails.delete(name).await.map_err(trail)
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_logging(&self, name: &str, on: bool) -> R<()> {
        self.trails.set_logging(name, on).await.map_err(trail)
    }

    /// `putSelectors`: one basic selector, with S3 data events for the buckets named.
    #[tracing::instrument(skip(self))]
    pub async fn put_selectors(&self, b: &SelectorsBody) -> R<()> {
        let data = (!b.data_buckets.is_empty()).then(|| {
            b.data_buckets
                .iter()
                .map(|x| format!("arn:aws:s3:::{x}/"))
                .collect::<Vec<_>>()
        });
        if !b.management && data.is_none() {
            return Err(AuditError::Refused(AppError::field(
                "management",
                "Record management events, data events, or both",
            )));
        }
        self.trails
            .put_selectors(&b.name, &b.read_write, b.management, data)
            .await
            .map_err(trail)
    }

    /// `addBucketPolicy`: adds the statements CloudTrail or Config needs to the bucket's policy,
    /// keeping the others.
    #[tracing::instrument(skip(self))]
    pub async fn add_bucket_policy(&self, b: &BucketPolicyBody) -> R<PolicyResult> {
        let current = match self.buckets.policy(&b.bucket).await {
            Ok(p) => p,
            Err(e) if e.code() == "NoSuchBucket" => {
                return Err(AuditError::Refused(AppError::not_found(
                    "BUCKET_NOT_FOUND",
                    "The bucket does not exist",
                )));
            }
            Err(e) if e.code() == "NoSuchBucketPolicy" => None,
            Err(e) => return Err(e),
        };
        let account = self.account.account().await?;
        let needs = needs_of(b.service, &b.bucket, &b.prefix, &account);
        let (text, added) = merge_policy(current.as_deref(), b.service, &needs);
        if added > 0
            && let Err(e) = self.buckets.put_policy(&b.bucket, &text).await
        {
            let message = e.message();
            let message = if message.is_empty() {
                "S3 refused the policy".to_owned()
            } else {
                message
            };
            return Err(AuditError::Refused(AppError::bad_request(
                "AWS_VALIDATION_ERROR",
                message,
            )));
        }
        Ok(PolicyResult {
            bucket: b.bucket.clone(),
            policy: text,
            added,
        })
    }
}
