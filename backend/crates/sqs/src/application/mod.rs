//! SQS use cases: one per file, all methods on [`SqsUseCases`].

use std::sync::Arc;

use crate::ports::out::QueueStore;

mod create_queue;
mod delete_messages;
mod delete_queue;
mod get_queue;
mod list_queues;
mod purge_queue;
mod receive_messages;
mod redrive_status;
mod send_message;
mod start_redrive;

#[derive(Clone)]
pub struct SqsUseCases {
    store: Arc<dyn QueueStore>,
}

impl SqsUseCases {
    pub fn new(store: Arc<dyn QueueStore>) -> Self {
        Self { store }
    }

    /// Every queue with its attributes. A queue deleted between List and GetQueueAttributes is skipped.
    async fn all_queues(&self) -> Result<Vec<crate::domain::Queue>, crate::error::SqsError> {
        let urls = self.store.list_urls().await?;
        let attributes =
            futures_util::future::join_all(urls.iter().map(|u| self.store.attributes(u))).await;
        Ok(urls
            .into_iter()
            .zip(attributes)
            .filter_map(|(url, attrs)| {
                attrs.ok().map(|attributes| crate::domain::Queue {
                    name: crate::domain::rules::name_from_url(&url).to_owned(),
                    url,
                    attributes,
                })
            })
            .collect())
    }
}
