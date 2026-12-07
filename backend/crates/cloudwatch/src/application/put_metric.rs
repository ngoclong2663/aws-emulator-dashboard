use super::CloudWatchUseCases;
use crate::{domain::Datum, error::CloudWatchError};

impl CloudWatchUseCases {
    /// Without a unit, the value takes the unit the metric already has: the emulator's
    /// GetMetricData returns only one unit when a metric holds several.
    #[tracing::instrument(skip(self))]
    pub async fn put_metric(&self, datum: &Datum) -> Result<(), CloudWatchError> {
        let unit = match &datum.unit {
            Some(u) => Some(u.clone()),
            None => {
                self.store
                    .latest_unit(&datum.namespace, &datum.name, &datum.dimensions)
                    .await?
            }
        };
        self.store
            .put_metric(&Datum {
                unit,
                ..datum.clone()
            })
            .await
    }
}
