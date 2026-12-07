use super::Route53UseCases;
use crate::error::{Missing, Route53Error};

impl Route53UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_health_check(&self, id: &str) -> Result<(), Route53Error> {
        let done = self.store.delete_health_check(id).await;
        done.map_err(|e| e.worded(Missing::HealthCheck))
    }
}
