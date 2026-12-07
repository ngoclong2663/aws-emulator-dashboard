use std::{collections::BTreeMap, time::Duration};

use async_trait::async_trait;
use reqwest::Client;

use crate::{
    domain::Reply,
    ports::out::{Edge, EdgeFailure},
};

const TIMEOUT: Duration = Duration::from_secs(5);
/// Stop reading after this much: the console shows the start and the size.
const BODY_READ_MAX: usize = 1024 * 1024;
const KEPT_HEADERS: &[&str] = &[
    "x-cache",
    "location",
    "content-type",
    "content-length",
    "age",
    "server",
    "x-amz-request-id",
];

/// [`Edge`] over HTTPS. The emulator's distributions use a self-signed certificate ("rcgen self
/// signed cert"); only 127.0.0.1 skips the check.
pub struct HttpsEdge {
    checked: Option<Client>,
    local: Option<Client>,
}

fn client(accept_any_certificate: bool) -> Option<Client> {
    Client::builder()
        .connect_timeout(TIMEOUT)
        .read_timeout(TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("emulator-console")
        .danger_accept_invalid_certs(accept_any_certificate)
        .build()
        .ok()
}

impl HttpsEdge {
    pub fn new() -> Self {
        Self {
            checked: client(false),
            local: client(true),
        }
    }
}

impl Default for HttpsEdge {
    fn default() -> Self {
        Self::new()
    }
}

/// Refused, timed out, reset, unreachable: what a container that doesn't publish the port gives.
fn failure(err: &reqwest::Error) -> EdgeFailure {
    if err.is_timeout() {
        return EdgeFailure::Unreachable;
    }
    let mut text = err.to_string();
    let mut source = std::error::Error::source(err);
    while let Some(e) = source {
        if let Some(io) = e.downcast_ref::<std::io::Error>() {
            use std::io::ErrorKind::*;
            if matches!(
                io.kind(),
                ConnectionRefused | ConnectionReset | TimedOut | HostUnreachable
            ) {
                return EdgeFailure::Unreachable;
            }
        }
        text = format!("{text}: {e}");
        source = e.source();
    }
    if text.contains("connection closed before message completed") {
        EdgeFailure::Unreachable
    } else if text.to_lowercase().contains("certificate") {
        EdgeFailure::Certificate(text)
    } else {
        EdgeFailure::Other(text)
    }
}

#[async_trait]
impl Edge for HttpsEdge {
    async fn get(&self, domain: &str, path: &str) -> Result<Reply, EdgeFailure> {
        let mut parts = domain.split(':');
        let host = parts.next().unwrap_or_default();
        let port = parts
            .next()
            .and_then(|p| p.parse::<u16>().ok())
            .unwrap_or(443);
        let client = if host == "127.0.0.1" {
            &self.local
        } else {
            &self.checked
        };
        let client = client
            .as_ref()
            .ok_or_else(|| EdgeFailure::Other("no HTTPS client".into()))?;
        let url = format!("https://{host}:{port}{path}");
        let mut res = client.get(&url).send().await.map_err(|e| failure(&e))?;
        let status = res.status();
        let mut headers = BTreeMap::new();
        for name in KEPT_HEADERS {
            let values: Vec<String> = res
                .headers()
                .get_all(*name)
                .iter()
                .map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned())
                .collect();
            if !values.is_empty() {
                headers.insert((*name).to_owned(), values.join(", "));
            }
        }
        let mut body = Vec::new();
        let mut bytes = 0;
        while let Ok(Some(chunk)) = res.chunk().await {
            bytes += chunk.len();
            if bytes > BODY_READ_MAX {
                break;
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Reply {
            status: status.as_u16(),
            status_text: status.canonical_reason().unwrap_or_default().to_owned(),
            headers,
            body: String::from_utf8_lossy(&body).into_owned(),
            bytes,
        })
    }
}
