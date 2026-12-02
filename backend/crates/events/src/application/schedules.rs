use super::EventsUseCases;
use crate::{
    domain::{Input, Schedule, ScheduleDetails},
    error::EventsError,
};

impl EventsUseCases {
    /// Of one group, or of all. One that ends and deletes itself meanwhile is left out.
    #[tracing::instrument(skip(self))]
    pub async fn list_schedules(&self, group: Option<&str>) -> Result<Vec<Schedule>, EventsError> {
        let names = self.store.schedule_names(group).await;
        let names = names.map_err(|e| match e {
            EventsError::ScheduleNotFound | EventsError::RuleNotFound => EventsError::GroupNotFound,
            other => other,
        })?;
        let mut found = Vec::new();
        // The list has neither the expression nor the time zone.
        for (group, name) in names {
            match self.store.schedule(&group, &name).await {
                Ok(details) => found.push(details.schedule),
                Err(EventsError::ScheduleNotFound) => {}
                Err(e) => return Err(e),
            }
        }
        found.sort_by(|a, b| (&a.group, &a.name).cmp(&(&b.group, &b.name)));
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_schedule(
        &self,
        group: &str,
        name: &str,
    ) -> Result<ScheduleDetails, EventsError> {
        self.store.schedule(group, name).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_schedule_input(&self, group: &str, name: &str) -> Result<Input, EventsError> {
        let input = self.store.schedule(group, name).await?.input;
        Ok(Input { input })
    }
}
