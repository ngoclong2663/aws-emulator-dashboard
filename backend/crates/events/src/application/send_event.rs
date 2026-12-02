use super::EventsUseCases;
use crate::{domain::Event, error::EventsError};

impl EventsUseCases {
    /// An unknown bus would get an event ID and lose the event, so it is looked up first.
    #[tracing::instrument(skip(self, event), fields(bus = %event.bus))]
    pub async fn send_event(&self, event: &Event) -> Result<String, EventsError> {
        self.store.bus_arn(&event.bus).await?;
        self.store.send(event).await
    }
}
