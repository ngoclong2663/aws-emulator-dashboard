use std::time::{SystemTime, UNIX_EPOCH};

use super::CloudFrontUseCases;
use crate::{
    domain::{
        RequestResult,
        explain::{ExplainInput, behavior_for, explain},
        rules,
    },
    error::CloudFrontError,
    ports::out::EdgeFailure,
};

/// Shown of the body: the first 2,048 characters (UTF-16 units, as JavaScript counts them).
const BODY_SHOWN: usize = 2048;

fn shown(body: &str) -> String {
    let mut units = 0;
    let mut out = String::new();
    for c in body.chars() {
        units += c.len_utf16();
        if units > BODY_SHOWN {
            break;
        }
        out.push(c);
    }
    out
}

impl CloudFrontUseCases {
    /// Sends a GET through the distribution, as a viewer would, and explains the reply.
    #[tracing::instrument(skip(self))]
    pub async fn request_through(
        &self,
        id: &str,
        path: &str,
    ) -> Result<RequestResult, CloudFrontError> {
        let work = async {
            let d = self.distribution_of_id(id).await?;
            let c = &d.config;
            let (plain, query) = rules::split_query(path);
            let reply = match self.edge.get(&d.domain, path).await {
                Ok(reply) => reply,
                Err(EdgeFailure::Unreachable) => {
                    let quoted = format!("'https://{}{path}'", d.domain);
                    let command = format!(
                        "docker exec aws-emulator-{} curl -sk -D - {quoted}",
                        self.emulator_port
                    );
                    return Err(CloudFrontError::Unreachable { command });
                }
                Err(EdgeFailure::Certificate(_)) => return Err(CloudFrontError::Certificate),
                Err(EdgeFailure::Other(m)) => return Err(CloudFrontError::Internal(m)),
            };
            let (origin_list, behaviors) = self.parts_of(&d).await;
            let behavior = behavior_for(&behaviors, plain);
            let group = c
                .groups
                .iter()
                .find(|g| Some(&g.id) == behavior.map(|b| &b.origin));
            let origin_id = match group {
                Some(g) => g.members.first(),
                None => behavior.map(|b| &b.origin),
            };
            let origin = origin_list.iter().find(|o| Some(&o.id) == origin_id);
            let pairs = rules::query_pairs(query);
            let error_pages: Vec<(i32, Option<String>)> = c
                .errors
                .iter()
                .map(|e| (e.code, e.page.clone().filter(|p| !p.is_empty())))
                .collect();
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as f64)
                .unwrap_or_default();
            let explained = explain(&ExplainInput {
                path: plain,
                query: &pairs,
                reply: &reply,
                enabled: c.enabled,
                geo_type: c.geo_type.as_deref().unwrap_or("none"),
                geo_countries: &c.geo_countries,
                behavior,
                origin,
                group,
                error_pages: &error_pages,
                now,
            });
            let mut headers = reply.headers.clone();
            headers.remove("x-amz-request-id");
            Ok(RequestResult {
                url: format!("https://{}{path}", d.domain),
                status: reply.status,
                status_text: reply.status_text.clone(),
                headers,
                body: shown(&reply.body),
                bytes: reply.bytes,
                behavior: behavior.and_then(|b| b.path.clone()),
                origin: group
                    .map(|g| g.id.clone())
                    .or_else(|| behavior.map(|b| b.origin.clone()))
                    .unwrap_or_default(),
                explain: explained,
            })
        };
        work.await.map_err(CloudFrontError::worded)
    }
}
