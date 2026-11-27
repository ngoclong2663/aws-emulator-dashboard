use tokio::io::AsyncReadExt;

use super::S3UseCases;
use crate::{
    domain::{
        PREVIEW_BYTES, Preview,
        rules::{PreviewKind, preview_kind},
    },
    error::S3Error,
};

impl S3UseCases {
    /// Text (first 1 MiB), formatted JSON, or an image flag for the browser to load inline.
    #[tracing::instrument(skip(self))]
    pub async fn object_preview(
        &self,
        bucket: &str,
        key: &str,
    ) -> Result<(Preview, Option<String>), S3Error> {
        let head = self.store.head(bucket, key).await?;
        let content_type = head.content_type.clone();
        let kind = preview_kind(content_type.as_deref().unwrap_or(""), key);
        let preview = match kind {
            PreviewKind::Image if head.size <= 10 * PREVIEW_BYTES => Preview::Image,
            PreviewKind::Image | PreviewKind::None => Preview::None,
            PreviewKind::Text { .. } if head.size == 0 => Preview::Text {
                text: String::new(),
                truncated: false,
            },
            PreviewKind::Text { json } => {
                let mut object = self
                    .store
                    .get(bucket, key, Some(format!("bytes=0-{}", PREVIEW_BYTES - 1)))
                    .await?;
                let mut raw = Vec::new();
                object
                    .body
                    .read_to_end(&mut raw)
                    .await
                    .map_err(|e| S3Error::Upload(e.to_string()))?;
                let text = String::from_utf8_lossy(&raw).into_owned();
                let truncated = head.size > PREVIEW_BYTES;
                match serde_json::from_str::<serde_json::Value>(&text) {
                    Ok(value) if json && !truncated => Preview::Json {
                        text: serde_json::to_string_pretty(&value).unwrap_or(text),
                        truncated,
                    },
                    _ => Preview::Text { text, truncated },
                }
            }
        };
        Ok((preview, content_type))
    }
}
