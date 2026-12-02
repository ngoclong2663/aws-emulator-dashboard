use super::LambdaUseCases;
use crate::{
    domain::{Code, rules},
    error::LambdaError,
};

impl LambdaUseCases {
    /// The zip is a zip, not too large, and holds the handler's file. A zip in S3 is checked from
    /// its end; when its names aren't there, the handler isn't checked.
    pub(super) async fn check_code(
        &self,
        code: &Code,
        runtime: &str,
        handler: &str,
    ) -> Result<(), LambdaError> {
        let names = match code {
            Code::Zip(bytes) => {
                if bytes.len() > rules::MAX_ZIP_BYTES {
                    return Err(LambdaError::ZipTooLarge(too_large()));
                }
                rules::zip_names(bytes, 0).map_err(|_| not_zip())?
            }
            Code::S3 { bucket, key } => {
                let Some(size) = self.store.object_size(bucket, key).await? else {
                    return Err(LambdaError::ZipNotFound(format!(
                        "s3://{bucket}/{key} does not exist"
                    )));
                };
                let read = size.min(rules::ZIP_TAIL_BYTES);
                let tail = self.store.object_tail(bucket, key, read).await?;
                let start = u64::try_from(size - read).unwrap_or_default();
                rules::zip_names(&tail, start).map_err(|_| not_zip())?
            }
        };
        if !rules::runnable(Some(runtime)) {
            return Ok(());
        }
        let Some(files) = rules::handler_files(runtime, handler) else {
            return Err(LambdaError::HandlerNotInZip(
                "A handler is a file and a function: file.function".into(),
            ));
        };
        match names {
            Some(names) if !files.iter().any(|f| names.contains(f)) => {
                Err(LambdaError::HandlerNotInZip(format!(
                    "The zip has no {}, so {handler} can't be found",
                    files.join(" or ")
                )))
            }
            _ => Ok(()),
        }
    }
}

fn not_zip() -> LambdaError {
    LambdaError::InvalidZip("This file isn't a zip".into())
}

fn too_large() -> String {
    "A zip sent from here is at most 12 MB. Upload it to S3 and deploy it from there".into()
}

pub fn too_large_error() -> LambdaError {
    LambdaError::ZipTooLarge(too_large())
}
