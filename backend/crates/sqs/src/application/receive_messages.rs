use super::SqsUseCases;
use crate::{
    domain::{Message, ReceiveOptions},
    error::SqsError,
};

impl SqsUseCases {
    /// Not read-only: received messages are hidden for the visibility timeout and their receive count goes up.
    #[tracing::instrument(skip(self))]
    pub async fn receive_messages(
        &self,
        name: &str,
        options: ReceiveOptions,
    ) -> Result<Vec<Message>, SqsError> {
        let url = self.store.url_of(name).await?;
        self.store.receive(&url, options).await
    }
}
