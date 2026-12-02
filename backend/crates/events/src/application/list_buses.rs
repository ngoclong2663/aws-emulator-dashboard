use super::EventsUseCases;
use crate::{domain::Bus, error::EventsError};

impl EventsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_buses(&self) -> Result<Vec<Bus>, EventsError> {
        let mut buses = self.store.buses().await?;
        for bus in &mut buses {
            bus.rule_count = self.store.rules(&bus.name).await?.len();
        }
        buses.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(buses)
    }
}
