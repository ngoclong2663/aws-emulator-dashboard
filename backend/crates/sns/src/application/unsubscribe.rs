use super::SnsUseCases;
use crate::error::{Missing, SnsError};

impl SnsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn unsubscribe(&self, arn: &str) -> Result<(), SnsError> {
        let work = async {
            self.store.subscription_attributes(arn).await?;
            self.store.unsubscribe(arn).await
        };
        work.await.map_err(|e| e.about(Missing::Subscription))
    }
}
