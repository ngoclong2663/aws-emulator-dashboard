//! `web/src/server/config/writes.ts`: the recorder and its channel, recording, and rules.

use cloudtrail::{application::with_policy_details, domain::policy::Deliverer};
use serde_json::{Map, Value};
use shared::error::AppError;
use stepfunctions::domain::json::parse;

use super::{ConfigUseCases, R};
use crate::{
    domain::{RuleBody, RuleInput, SetupBody, catalog::rule_of},
    error::{AuditError, config},
};

impl ConfigUseCases {
    /// `putSetup`: the recorder (every supported type) and its delivery channel, then start it.
    #[tracing::instrument(skip(self))]
    pub async fn put_setup(&self, b: &SetupBody) -> R<()> {
        let (recorder, channel) = tokio::try_join!(self.recorder_of(), self.channel_of())?;
        let name = recorder.map_or_else(|| "default".to_owned(), |r| r.name);
        self.config
            .put_recorder(&name, &b.role_arn)
            .await
            .map_err(config)?;
        let channel_name = channel.map_or_else(|| "default".to_owned(), |c| c.name);
        let prefix = (!b.prefix.is_empty()).then_some(b.prefix.as_str());
        if let Err(e) = self
            .config
            .put_channel(&channel_name, &b.bucket, prefix)
            .await
            .map_err(config)
        {
            return Err(with_policy_details(
                e,
                Deliverer::Config,
                &b.bucket,
                &b.prefix,
                self.account.as_ref(),
            )
            .await);
        }
        if b.start {
            self.config
                .set_recording(&name, true)
                .await
                .map_err(config)?;
        }
        Ok(())
    }

    /// `setRecording`: start or stop the recorder.
    #[tracing::instrument(skip(self))]
    pub async fn set_recording(&self, on: bool) -> R<()> {
        let recorder = self.recorder_of().await?.ok_or_else(|| {
            AuditError::Refused(AppError::not_found(
                "RECORDER_NOT_FOUND",
                "There is no configuration recorder",
            ))
        })?;
        self.config
            .set_recording(&recorder.name, on)
            .await
            .map_err(config)
    }

    /// `putRule`: a managed rule, with its parameters and scope.
    #[tracing::instrument(skip(self))]
    pub async fn put_rule(&self, b: &RuleBody) -> R<String> {
        let rule = rule_of(&b.identifier);
        let types: Vec<String> = if b.types.is_empty() {
            rule.map(|r| r.types.iter().map(|t| (*t).to_owned()).collect())
                .unwrap_or_default()
        } else {
            b.types.clone()
        };
        let mut params = Map::new();
        for (k, v) in b.params.iter().filter(|(_, v)| !v.is_empty()) {
            params.insert(k.clone(), Value::String(v.clone()));
        }
        // JSON.stringify writes integer keys first.
        let text = parse(&Value::Object(params).to_string())
            .map(|v| v.to_string())
            .unwrap_or_default();
        let input = RuleInput {
            name: b.name.clone(),
            description: rule.map(|r| r.description.to_owned()),
            identifier: b.identifier.clone(),
            scope_types: types,
            input_parameters: (text != "{}").then_some(text),
        };
        self.config.put_rule(&input).await.map_err(config)?;
        Ok(b.name.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_rule(&self, name: &str) -> R<()> {
        self.config.delete_rule(name).await.map_err(config)
    }

    #[tracing::instrument(skip(self))]
    pub async fn evaluate_rules(&self, names: &[String]) -> R<()> {
        self.config.evaluate(names).await.map_err(config)
    }
}
