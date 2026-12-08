use std::collections::BTreeMap;

use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{HttpStageInput, StageFields, Throttle},
    error::{API_MISSING, STAGE_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Creates or changes a stage: auto deploy, throttling (default and per route), access logs
    /// and variables.
    #[tracing::instrument(skip(self, b))]
    pub async fn put_http_stage(&self, b: &HttpStageInput) -> R<()> {
        let routes: BTreeMap<String, Throttle> = b
            .route_settings
            .iter()
            .map(|r| {
                (
                    r.route_key.clone(),
                    Throttle {
                        rate: r.rate,
                        burst: r.burst,
                    },
                )
            })
            .collect();
        // The emulator's account is always 000000000000.
        let access_log = b.access_log_group.as_ref().map(|g| {
            (
                format!("arn:aws:logs:{}:000000000000:log-group:{g}", self.region),
                b.access_log_format.clone(),
            )
        });
        if b.create {
            let fields = StageFields {
                name: b.name.clone(),
                auto_deploy: b.auto_deploy,
                default_throttle: b.throttle,
                route_settings: Some(routes),
                access_log,
                variables: Some(b.variables.clone()),
            };
            return self
                .store
                .create_stage(&b.api_id, &fields)
                .await
                .map_err(gateway(API_MISSING));
        }
        let missing = gateway(STAGE_MISSING);
        let current = self
            .store
            .stage(&b.api_id, &b.name)
            .await
            .map_err(&missing)?;
        for (key, _, _) in &current.route_settings {
            if !routes.contains_key(key) {
                self.store
                    .delete_route_settings(&b.api_id, &b.name, key)
                    .await
                    .map_err(&missing)?;
            }
        }
        let had_log = current
            .access_log
            .as_ref()
            .is_some_and(|(arn, _)| arn.as_deref().is_some_and(|a| !a.is_empty()));
        let fields = StageFields {
            name: b.name.clone(),
            auto_deploy: b.auto_deploy,
            default_throttle: b.throttle,
            route_settings: (!routes.is_empty()).then_some(routes),
            access_log: access_log.clone(),
            // The map replaces the stage's variables.
            variables: Some(b.variables.clone()),
        };
        self.store
            .update_stage(&b.api_id, &fields)
            .await
            .map_err(&missing)?;
        if access_log.is_none() && had_log {
            self.store
                .delete_access_log_settings(&b.api_id, &b.name)
                .await
                .map_err(&missing)?;
        }
        Ok(())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_http_stage(&self, api_id: &str, name: &str) -> R<()> {
        self.store
            .delete_stage(api_id, name)
            .await
            .map_err(gateway(STAGE_MISSING))
    }
}
