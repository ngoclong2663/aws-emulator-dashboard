use super::EventsUseCases;
use crate::{domain::ListedRule, error::EventsError};

impl EventsUseCases {
    /// Of one bus, or of all.
    #[tracing::instrument(skip(self))]
    pub async fn list_rules(&self, bus: Option<&str>) -> Result<Vec<ListedRule>, EventsError> {
        let buses = match bus {
            Some(name) => vec![name.to_owned()],
            None => {
                let all = self.store.buses().await?;
                all.into_iter().map(|b| b.name).collect()
            }
        };
        let mut found = Vec::new();
        for bus in &buses {
            for rule in self.store.rules(bus).await? {
                let targets = self.store.targets(bus, &rule.name).await?;
                let mut targets: Vec<String> = targets.into_iter().map(|t| t.arn).collect();
                targets.sort();
                found.push(ListedRule { rule, targets });
            }
        }
        found.sort_by(|a, b| (&a.rule.bus, &a.rule.name).cmp(&(&b.rule.bus, &b.rule.name)));
        Ok(found)
    }
}
