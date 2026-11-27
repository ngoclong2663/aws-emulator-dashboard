use super::SqsUseCases;
use crate::{
    domain::{Queue, QueueDetails},
    error::SqsError,
};

impl SqsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_queue(&self, name: &str) -> Result<QueueDetails, SqsError> {
        let url = self.store.url_of(name).await?;
        let (attributes, tags, all) = tokio::try_join!(
            self.store.attributes(&url),
            self.store.tags(&url),
            self.all_queues()
        )?;
        Ok(QueueDetails {
            queue: Queue {
                name: name.to_owned(),
                url,
                attributes,
            },
            all,
            tags,
        })
    }
}
