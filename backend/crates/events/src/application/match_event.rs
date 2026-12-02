use shared::aws::iso_from_millis;

use super::EventsUseCases;
use crate::{
    domain::{Event, Match, rules},
    error::EventsError,
};

fn now() -> String {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    iso_from_millis(since.map(|d| d.as_millis() as i64).unwrap_or_default())
}

impl EventsUseCases {
    /// Asks the emulator about each rule of the bus that has a pattern. Those AWS manages, such as
    /// an archive's, are left out.
    #[tracing::instrument(skip(self, event), fields(bus = %event.bus))]
    pub async fn match_event(&self, event: &Event) -> Result<Vec<Match>, EventsError> {
        let arn = self.store.bus_arn(&event.bus).await?;
        let text = rules::event_json(event, &arn, &now());
        let mut found = Vec::new();
        for rule in self.store.rules(&event.bus).await? {
            let Some(pattern) = rule.pattern.filter(|_| rule.managed_by.is_none()) else {
                continue;
            };
            let matches = self.store.pattern_matches(&pattern, &text).await?;
            let failed_last_hour = if matches {
                self.store.failed_last_hour(&event.bus, &rule.name).await
            } else {
                None
            };
            found.push(Match {
                name: rule.name,
                state: rule.state,
                matches,
                failed_last_hour,
            });
        }
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }
}
