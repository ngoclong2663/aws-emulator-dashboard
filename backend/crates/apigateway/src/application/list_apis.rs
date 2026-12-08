use super::{ApiGatewayUseCases, R, stage_url, text};
use crate::domain::{ApiSummary, collate::locale_cmp};

impl ApiGatewayUseCases {
    /// HTTP (and WebSocket) APIs and REST APIs in one list, by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_apis(&self) -> R<Vec<ApiSummary>> {
        let (http, rest) = tokio::try_join!(self.store.http_apis(), self.store.rest_apis())?;
        let mut apis: Vec<ApiSummary> = http
            .into_iter()
            .map(|a| {
                let kind = if a.protocol.as_deref() == Some("WEBSOCKET") {
                    "websocket"
                } else {
                    "http"
                };
                let id = a.id.unwrap_or_default();
                ApiSummary {
                    url: (kind == "http").then(|| stage_url(&self.endpoint, &id, "http", None)),
                    id,
                    name: a.name.unwrap_or_default(),
                    kind: kind.into(),
                    description: text(a.description),
                    aws_endpoint: text(a.endpoint),
                    created: a.created,
                    tags: a.tags,
                }
            })
            .collect();
        apis.extend(rest.into_iter().map(|a| {
            let shown = a.id.clone().unwrap_or_else(|| "undefined".into());
            let id = a.id.unwrap_or_default();
            ApiSummary {
                url: Some(stage_url(&self.endpoint, &id, "rest", None)),
                aws_endpoint: Some(format!(
                    "https://{shown}.execute-api.{}.amazonaws.com",
                    self.region
                )),
                id,
                name: a.name.unwrap_or_default(),
                kind: "rest".into(),
                description: text(a.description),
                created: a.created,
                tags: a.tags,
            }
        }));
        apis.sort_by(|x, y| locale_cmp(&x.name, &y.name).then_with(|| locale_cmp(&x.id, &y.id)));
        Ok(apis)
    }
}
