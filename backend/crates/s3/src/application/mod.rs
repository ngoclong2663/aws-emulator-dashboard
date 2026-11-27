//! S3 use cases: one per file, all methods on [`S3UseCases`].

use std::sync::Arc;

use crate::ports::out::ObjectStore;

mod create_bucket;
mod create_folder;
mod delete_bucket;
mod delete_objects;
mod empty_bucket;
mod get_object;
mod list_buckets;
mod list_objects;
mod object_details;
mod object_preview;
mod upload_object;

pub use delete_objects::DeleteResult;
pub use list_buckets::BucketSummary;
pub use object_details::ObjectDetails;
pub use upload_object::UploadCounter;

#[derive(Clone)]
pub struct S3UseCases {
    store: Arc<dyn ObjectStore>,
    max_upload_bytes: u64,
}

impl S3UseCases {
    pub fn new(store: Arc<dyn ObjectStore>, max_upload_bytes: u64) -> Self {
        Self {
            store,
            max_upload_bytes,
        }
    }

    pub fn max_upload_bytes(&self) -> u64 {
        self.max_upload_bytes
    }
}
