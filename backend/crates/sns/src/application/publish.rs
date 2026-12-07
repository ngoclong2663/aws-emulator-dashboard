use super::SnsUseCases;
use crate::{
    domain::{Message, Published},
    error::{Missing, SnsError},
};

impl SnsUseCases {
    #[tracing::instrument(skip(self, message), fields(topic = %message.topic_arn))]
    pub async fn publish(&self, message: &Message) -> Result<Published, SnsError> {
        let sent = self.store.publish(message).await;
        sent.map_err(|e| e.about(Missing::Topic))
    }
}
