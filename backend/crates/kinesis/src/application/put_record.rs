use super::KinesisUseCases;
use crate::{
    domain::{PutRequest, PutResult},
    error::KinesisError,
};

impl KinesisUseCases {
    #[tracing::instrument(skip(self, r), fields(stream = %r.stream))]
    pub async fn put_record(&self, r: &PutRequest) -> Result<PutResult, KinesisError> {
        let put = self.store.put(r).await;
        put.map_err(|e| e.about("INVALID_RECORD"))
    }
}
