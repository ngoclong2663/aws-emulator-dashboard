use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};

use futures_util::StreamExt;

use super::S3UseCases;
use crate::{domain::MAX_OBJECTS_PER_BUCKET, error::S3Error, ports::out::UploadStream};

/// Tracks the bucket's object count across the files of one upload request.
pub struct UploadCounter {
    objects: u64,
}

impl S3UseCases {
    /// Counts the bucket once before a request's files are uploaded.
    pub async fn start_upload(&self, bucket: &str) -> Result<UploadCounter, S3Error> {
        Ok(UploadCounter {
            objects: self.store.usage(bucket).await?.object_count,
        })
    }

    /// Streams one file to `prefix + file_name`, enforcing the size and object limits.
    #[tracing::instrument(skip(self, counter, body))]
    pub async fn upload_object(
        &self,
        counter: &mut UploadCounter,
        bucket: &str,
        prefix: &str,
        file_name: &str,
        content_type: &str,
        body: UploadStream<'_>,
    ) -> Result<(String, u64), S3Error> {
        if counter.objects + 1 > MAX_OBJECTS_PER_BUCKET {
            return Err(S3Error::ObjectLimit {
                object_count: counter.objects,
                incoming: 1,
                max: MAX_OBJECTS_PER_BUCKET,
            });
        }
        let max = self.max_upload_bytes;
        let seen = Arc::new(AtomicU64::new(0));
        let tracked = seen.clone();
        let limited = body
            .map(move |chunk| {
                let chunk = chunk?;
                if tracked.fetch_add(chunk.len() as u64, Ordering::Relaxed) + chunk.len() as u64
                    > max
                {
                    return Err(std::io::Error::other("file too large"));
                }
                Ok(chunk)
            })
            .boxed();

        let key = format!("{prefix}{file_name}");
        let content_type = if content_type.is_empty() {
            "application/octet-stream"
        } else {
            content_type
        };
        match self
            .store
            .put_stream(bucket, &key, content_type, limited)
            .await
        {
            Ok(size) => {
                counter.objects += 1;
                Ok((key, size))
            }
            Err(_) if seen.load(Ordering::Relaxed) > max => Err(S3Error::FileTooLarge {
                file: file_name.to_owned(),
                max_mib: max / 1024 / 1024,
            }),
            Err(err) => Err(err),
        }
    }
}
