use super::Route53UseCases;
use crate::{
    domain::{CreatedId, HealthCheckInput, NewHealthCheck},
    error::{Missing, Route53Error},
};

fn int(n: i64) -> i32 {
    i32::try_from(n).unwrap_or(i32::MAX)
}

impl Route53UseCases {
    /// An HTTP, HTTPS or TCP check (port 80 or 443 and path / by default) or a calculated one.
    #[tracing::instrument(skip(self))]
    pub async fn create_health_check(
        &self,
        input: &HealthCheckInput,
    ) -> Result<CreatedId, Route53Error> {
        let config = if input.kind == "CALCULATED" {
            let threshold = input
                .health_threshold
                .unwrap_or(input.children.len() as i64);
            NewHealthCheck {
                kind: input.kind.clone(),
                children: input.children.clone(),
                health_threshold: Some(int(threshold)),
                inverted: input.inverted,
                ..Default::default()
            }
        } else {
            let port = input
                .port
                .unwrap_or(if input.kind == "HTTPS" { 443 } else { 80 });
            let path =
                (input.kind != "TCP").then(|| input.path.clone().unwrap_or_else(|| "/".into()));
            NewHealthCheck {
                kind: input.kind.clone(),
                ip: input.ip.clone(),
                domain: input.domain.clone(),
                port: Some(int(port)),
                path,
                interval: Some(int(input.interval)),
                failure_threshold: Some(int(input.failure_threshold)),
                inverted: input.inverted,
                ..Default::default()
            }
        };
        let work = async {
            let id = self.store.create_health_check(&config).await?;
            if let Some(name) = input.name.as_deref().filter(|n| !n.is_empty()) {
                self.store.name_health_check(&id, name).await?;
            }
            Ok(CreatedId { id })
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::HealthCheck))
    }
}
