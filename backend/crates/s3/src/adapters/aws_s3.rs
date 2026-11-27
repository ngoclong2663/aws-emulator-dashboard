use async_trait::async_trait;
use aws_sdk_s3::{
    primitives::ByteStream,
    types::{CompletedMultipartUpload, CompletedPart, Delete, ObjectIdentifier},
};
use aws_smithy_types::date_time::{DateTime, Format};
use bytes::BytesMut;
use futures_util::StreamExt;
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{
        Bucket, BucketUsage, DeleteFailure, Listing, ObjectBody, ObjectEntry, ObjectHead, PART_SIZE,
    },
    error::S3Error,
    ports::out::{ObjectStore, UploadStream},
};

/// [`ObjectStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsS3Store {
    aws: AwsClients,
}

impl AwsS3Store {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn s3(&self) -> Result<aws_sdk_s3::Client, S3Error> {
        Ok(self.aws.get().await?.s3)
    }
}

fn iso(dt: Option<&DateTime>) -> Option<String> {
    dt.and_then(|d| d.fmt(Format::DateTime).ok())
}

fn clean_etag(etag: Option<&str>) -> Option<String> {
    etag.map(|e| e.replace('"', ""))
}

/// Reads until the buffer holds at least one part, or the stream ends. Returns true at the end.
async fn fill(stream: &mut UploadStream<'_>, buf: &mut BytesMut) -> Result<bool, S3Error> {
    while buf.len() < PART_SIZE {
        match stream.next().await {
            Some(chunk) => {
                buf.extend_from_slice(&chunk.map_err(|e| S3Error::Upload(e.to_string()))?)
            }
            None => return Ok(true),
        }
    }
    Ok(false)
}

#[async_trait]
impl ObjectStore for AwsS3Store {
    async fn list_buckets(&self) -> Result<Vec<Bucket>, S3Error> {
        let out = self
            .s3()
            .await?
            .list_buckets()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .buckets()
            .iter()
            .map(|b| Bucket {
                name: b.name().unwrap_or_default().to_owned(),
                created_at: iso(b.creation_date()),
            })
            .collect())
    }

    async fn usage(&self, bucket: &str) -> Result<BucketUsage, S3Error> {
        let s3 = self.s3().await?;
        let mut usage = BucketUsage::default();
        let mut token: Option<String> = None;
        loop {
            let page = s3
                .list_objects_v2()
                .bucket(bucket)
                .max_keys(1000)
                .set_continuation_token(token.clone())
                .send()
                .await
                .map_err(aws_failure)?;
            for item in page.contents() {
                usage.object_count += 1;
                usage.total_bytes += item.size().unwrap_or(0).max(0) as u64;
            }
            token = if page.is_truncated() == Some(true) {
                page.next_continuation_token().map(str::to_owned)
            } else {
                None
            };
            if token.is_none() {
                return Ok(usage);
            }
        }
    }

    async fn create_bucket(&self, bucket: &str) -> Result<(), S3Error> {
        self.s3()
            .await?
            .create_bucket()
            .bucket(bucket)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_bucket(&self, bucket: &str) -> Result<(), S3Error> {
        self.s3()
            .await?
            .delete_bucket()
            .bucket(bucket)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn empty_bucket(&self, bucket: &str) -> Result<u64, S3Error> {
        let s3 = self.s3().await?;
        let mut removed = 0;
        let (mut key_marker, mut version_marker): (Option<String>, Option<String>) = (None, None);
        loop {
            let page = s3
                .list_object_versions()
                .bucket(bucket)
                .set_key_marker(key_marker.clone())
                .set_version_id_marker(version_marker.clone())
                .send()
                .await
                .map_err(aws_failure)?;
            let mut targets = Vec::new();
            for (key, version) in page
                .versions()
                .iter()
                .map(|v| (v.key(), v.version_id()))
                .chain(
                    page.delete_markers()
                        .iter()
                        .map(|m| (m.key(), m.version_id())),
                )
            {
                if let Some(key) = key {
                    let id = ObjectIdentifier::builder()
                        .key(key)
                        .set_version_id(version.map(str::to_owned))
                        .build()
                        .map_err(|e| S3Error::Invalid(e.to_string()))?;
                    targets.push(id);
                }
            }
            for batch in targets.chunks(1000) {
                let delete = Delete::builder()
                    .set_objects(Some(batch.to_vec()))
                    .quiet(true)
                    .build()
                    .map_err(|e| S3Error::Invalid(e.to_string()))?;
                s3.delete_objects()
                    .bucket(bucket)
                    .delete(delete)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                removed += batch.len() as u64;
            }
            if page.is_truncated() == Some(true) {
                key_marker = page.next_key_marker().map(str::to_owned);
                version_marker = page.next_version_id_marker().map(str::to_owned);
            } else {
                return Ok(removed);
            }
        }
    }

    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        limit: i32,
        token: Option<String>,
    ) -> Result<Listing, S3Error> {
        let page = self
            .s3()
            .await?
            .list_objects_v2()
            .bucket(bucket)
            .prefix(prefix)
            .delimiter("/")
            .max_keys(limit)
            .set_continuation_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(Listing {
            folders: page
                .common_prefixes()
                .iter()
                .filter_map(|p| p.prefix().map(str::to_owned))
                .collect(),
            objects: page
                .contents()
                .iter()
                .map(|o| ObjectEntry {
                    key: o.key().unwrap_or_default().to_owned(),
                    size: o.size().unwrap_or(0).max(0) as u64,
                    last_modified: iso(o.last_modified()),
                    etag: clean_etag(o.e_tag()),
                    storage_class: o.storage_class().map(|s| s.as_str().to_owned()),
                })
                .collect(),
            next_token: if page.is_truncated() == Some(true) {
                page.next_continuation_token().map(str::to_owned)
            } else {
                None
            },
        })
    }

    async fn keys_under_prefix(&self, bucket: &str, prefix: &str) -> Result<Vec<String>, S3Error> {
        let s3 = self.s3().await?;
        let mut keys = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = s3
                .list_objects_v2()
                .bucket(bucket)
                .prefix(prefix)
                .max_keys(1000)
                .set_continuation_token(token.clone())
                .send()
                .await
                .map_err(aws_failure)?;
            keys.extend(
                page.contents()
                    .iter()
                    .filter_map(|o| o.key().map(str::to_owned)),
            );
            token = if page.is_truncated() == Some(true) {
                page.next_continuation_token().map(str::to_owned)
            } else {
                None
            };
            if token.is_none() {
                return Ok(keys);
            }
        }
    }

    async fn delete_keys(
        &self,
        bucket: &str,
        keys: &[String],
    ) -> Result<(u64, Vec<DeleteFailure>), S3Error> {
        let s3 = self.s3().await?;
        let (mut deleted, mut failures) = (0u64, Vec::new());
        for batch in keys.chunks(1000) {
            let objects = batch
                .iter()
                .map(|k| {
                    ObjectIdentifier::builder()
                        .key(k)
                        .build()
                        .map_err(|e| S3Error::Invalid(e.to_string()))
                })
                .collect::<Result<Vec<_>, _>>()?;
            let delete = Delete::builder()
                .set_objects(Some(objects))
                .quiet(true)
                .build()
                .map_err(|e| S3Error::Invalid(e.to_string()))?;
            let out = s3
                .delete_objects()
                .bucket(bucket)
                .delete(delete)
                .send()
                .await
                .map_err(aws_failure)?;
            let errors = out.errors();
            deleted += (batch.len() - errors.len()) as u64;
            failures.extend(errors.iter().map(|e| DeleteFailure {
                key: e.key().unwrap_or_default().to_owned(),
                message: e.message().or(e.code()).unwrap_or("Failed").to_owned(),
            }));
        }
        Ok((deleted, failures))
    }

    async fn put_stream(
        &self,
        bucket: &str,
        key: &str,
        content_type: &str,
        mut body: UploadStream<'_>,
    ) -> Result<u64, S3Error> {
        let s3 = self.s3().await?;
        let mut buf = BytesMut::with_capacity(PART_SIZE);
        if fill(&mut body, &mut buf).await? {
            let size = buf.len() as u64;
            s3.put_object()
                .bucket(bucket)
                .key(key)
                .content_type(content_type)
                .body(ByteStream::from(buf.freeze()))
                .send()
                .await
                .map_err(aws_failure)?;
            return Ok(size);
        }

        let upload = s3
            .create_multipart_upload()
            .bucket(bucket)
            .key(key)
            .content_type(content_type)
            .send()
            .await
            .map_err(aws_failure)?;
        let upload_id = upload.upload_id().unwrap_or_default().to_owned();
        let result: Result<(Vec<CompletedPart>, u64), S3Error> = async {
            let (mut parts, mut size, mut number) = (Vec::new(), 0u64, 1i32);
            loop {
                let ended = if buf.len() >= PART_SIZE {
                    false
                } else {
                    fill(&mut body, &mut buf).await?
                };
                if !buf.is_empty() {
                    let chunk = buf.split().freeze();
                    size += chunk.len() as u64;
                    let out = s3
                        .upload_part()
                        .bucket(bucket)
                        .key(key)
                        .upload_id(&upload_id)
                        .part_number(number)
                        .body(ByteStream::from(chunk))
                        .send()
                        .await
                        .map_err(aws_failure)?;
                    parts.push(
                        CompletedPart::builder()
                            .part_number(number)
                            .set_e_tag(out.e_tag().map(str::to_owned))
                            .build(),
                    );
                    number += 1;
                }
                if ended {
                    return Ok((parts, size));
                }
            }
        }
        .await;

        match result {
            Ok((parts, size)) => {
                s3.complete_multipart_upload()
                    .bucket(bucket)
                    .key(key)
                    .upload_id(&upload_id)
                    .multipart_upload(
                        CompletedMultipartUpload::builder()
                            .set_parts(Some(parts))
                            .build(),
                    )
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok(size)
            }
            Err(err) => {
                let _ = s3
                    .abort_multipart_upload()
                    .bucket(bucket)
                    .key(key)
                    .upload_id(&upload_id)
                    .send()
                    .await;
                Err(err)
            }
        }
    }

    async fn put_empty(&self, bucket: &str, key: &str) -> Result<(), S3Error> {
        self.s3()
            .await?
            .put_object()
            .bucket(bucket)
            .key(key)
            .body(ByteStream::from_static(b""))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn head(&self, bucket: &str, key: &str) -> Result<ObjectHead, S3Error> {
        let out = self
            .s3()
            .await?
            .head_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .map_err(aws_failure)?;
        let mut metadata: Vec<(String, String)> = out
            .metadata()
            .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default();
        metadata.sort();
        Ok(ObjectHead {
            size: out.content_length().unwrap_or(0).max(0) as u64,
            content_type: out.content_type().map(str::to_owned),
            etag: clean_etag(out.e_tag()),
            last_modified: iso(out.last_modified()),
            storage_class: Some(
                out.storage_class()
                    .map(|s| s.as_str().to_owned())
                    .unwrap_or_else(|| "STANDARD".into()),
            ),
            version_id: out.version_id().filter(|v| *v != "null").map(str::to_owned),
            server_side_encryption: out.server_side_encryption().map(|s| s.as_str().to_owned()),
            metadata,
        })
    }

    async fn tags(&self, bucket: &str, key: &str) -> Result<Vec<(String, String)>, S3Error> {
        let out = self
            .s3()
            .await?
            .get_object_tagging()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .tag_set()
            .iter()
            .map(|t| (t.key().to_owned(), t.value().to_owned()))
            .collect())
    }

    async fn get(
        &self,
        bucket: &str,
        key: &str,
        range: Option<String>,
    ) -> Result<ObjectBody, S3Error> {
        let out = self
            .s3()
            .await?
            .get_object()
            .bucket(bucket)
            .key(key)
            .set_range(range)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(ObjectBody {
            content_type: out.content_type().map(str::to_owned),
            content_length: out.content_length().map(|l| l.max(0) as u64),
            etag: out.e_tag().map(str::to_owned),
            body: Box::pin(out.body.into_async_read()),
        })
    }
}
