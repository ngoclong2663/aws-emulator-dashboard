//! SNS use cases, all methods on [`SnsUseCases`].

use std::sync::Arc;

use crate::ports::out::TopicStore;

mod delivery;
mod get_topic;
mod list_topics;
mod publish;
mod unsubscribe;
mod update_subscription;

#[derive(Clone)]
pub struct SnsUseCases {
    store: Arc<dyn TopicStore>,
}

impl SnsUseCases {
    pub fn new(store: Arc<dyn TopicStore>) -> Self {
        Self { store }
    }
}
