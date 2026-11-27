use std::pin::Pin;

use tokio::io::AsyncRead;

/// The emulator rejects any request body over 16 MiB (measured on 1.0.635).
pub const MAX_REQUEST_BYTES: u64 = 16 * 1024 * 1024;
/// The emulator keeps at most 1,000 objects per bucket (measured on 1.0.635).
pub const MAX_OBJECTS_PER_BUCKET: u64 = 1000;
/// Multipart part size: well under the 16 MiB request limit.
pub const PART_SIZE: usize = 8 * 1024 * 1024;
/// Text previews read at most the first 1 MiB.
pub const PREVIEW_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone)]
pub struct Bucket {
    pub name: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct BucketUsage {
    pub object_count: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone)]
pub struct ObjectEntry {
    pub key: String,
    pub size: u64,
    pub last_modified: Option<String>,
    pub etag: Option<String>,
    pub storage_class: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Listing {
    pub folders: Vec<String>,
    pub objects: Vec<ObjectEntry>,
    pub next_token: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ObjectHead {
    pub size: u64,
    pub content_type: Option<String>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub storage_class: Option<String>,
    pub version_id: Option<String>,
    pub server_side_encryption: Option<String>,
    pub metadata: Vec<(String, String)>,
}

pub struct ObjectBody {
    pub content_type: Option<String>,
    pub content_length: Option<u64>,
    pub etag: Option<String>,
    pub body: Pin<Box<dyn AsyncRead + Send>>,
}

#[derive(Debug, Clone)]
pub struct DeleteFailure {
    pub key: String,
    pub message: String,
}

pub enum Preview {
    Text { text: String, truncated: bool },
    Json { text: String, truncated: bool },
    Image,
    None,
}

/// The last path segment: "docs/readme.txt" → "readme.txt", "docs/" → "docs".
pub fn last_segment(path: &str) -> &str {
    let trimmed = path.strip_suffix('/').unwrap_or(path);
    trimmed.rsplit('/').next().unwrap_or(trimmed)
}
