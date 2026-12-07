use futures::future::try_join_all;

use super::KinesisUseCases;
use crate::{domain::Stream, error::KinesisError};

impl KinesisUseCases {
    /// By name.
    #[tracing::instrument(skip(self))]
    pub async fn list_streams(&self) -> Result<Vec<Stream>, KinesisError> {
        let names = self.store.stream_names().await?;
        let found = names
            .into_iter()
            .filter(|n| !n.is_empty())
            .map(|n| async move {
                match self.store.summary(&n).await {
                    Ok(s) => Ok(Some(s.stream)),
                    // A stream deleted between the two calls is left out.
                    Err(KinesisError::Aws(f))
                        if f.code.as_deref() == Some("ResourceNotFoundException") =>
                    {
                        Ok(None)
                    }
                    Err(e) => Err(e),
                }
            });
        let mut streams: Vec<Stream> = try_join_all(found).await?.into_iter().flatten().collect();
        streams.sort_by(|x, y| x.name.cmp(&y.name));
        Ok(streams)
    }
}
