//! Calls an API on the emulator's main port the way the Next.js server does (`node:https`): the
//! same request line and headers (Host, `Connection: keep-alive`, a chunked body), trusting only
//! the emulator's certificate, without following redirects. HTTP/1.1 is written by hand so the
//! header names keep the case the console typed, as Node sends them.

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use async_trait::async_trait;
use rustls::pki_types::{CertificateDer, ServerName, pem::PemObject};
use shared::{aws::AwsClients, error::AppError};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};
use tokio_rustls::TlsConnector;

use crate::{
    domain::{Header, Reply, RequestInput},
    error::ApiGatewayError,
    ports::out::{Invoker, R},
};

/// The body is cut after this many characters.
const MAX_BODY: usize = 32_768;
/// Node's socket timeout: how long the API may stay silent.
const IDLE: Duration = Duration::from_secs(30);

/// [`Invoker`] over HTTPS with the emulator's CA certificate.
pub struct HttpsInvoker {
    aws: AwsClients,
}

impl HttpsInvoker {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn internal(message: &str) -> ApiGatewayError {
    ApiGatewayError::Refused(AppError::internal(std::io::Error::other(
        message.to_owned(),
    )))
}

fn unreachable(err: impl std::fmt::Display) -> ApiGatewayError {
    ApiGatewayError::Refused(
        AppError::unavailable("EMULATOR_UNREACHABLE", "AWS Emulator did not answer")
            .with_source(std::io::Error::other(err.to_string())),
    )
}

fn tls_refused(err: impl std::fmt::Display) -> ApiGatewayError {
    ApiGatewayError::Refused(
        AppError::unavailable(
            "EMULATOR_TLS_ERROR",
            "The emulator certificate was rejected. Restart the console after restarting the emulator.",
        )
        .with_source(std::io::Error::other(err.to_string())),
    )
}

/// An I/O failure as Node reports it: certificate problems, network problems, or anything else.
fn io_failure(err: std::io::Error) -> ApiGatewayError {
    let text = format!("{err} {err:?}").to_lowercase();
    if text.contains("certificate") || text.contains("self-signed") || text.contains("altnames") {
        return tls_refused(err);
    }
    use std::io::ErrorKind::*;
    match err.kind() {
        ConnectionRefused | ConnectionReset | ConnectionAborted | TimedOut | HostUnreachable
        | BrokenPipe | UnexpectedEof | NotConnected => unreachable(err),
        _ => ApiGatewayError::Refused(AppError::internal(err)),
    }
}

/// Node's check of a header value: tab, printable ASCII and Latin-1 only.
fn valid_value(value: &str) -> bool {
    value.chars().all(|c| {
        c == '\t' || ('\u{20}'..='\u{7e}').contains(&c) || ('\u{80}'..='\u{ff}').contains(&c)
    })
}

/// Latin-1 bytes, as Node writes header strings.
fn latin1(text: &str) -> Vec<u8> {
    text.chars().map(|c| c as u32 as u8).collect()
}

/// The headers as Node's `setHeader` keeps them: one per name in any case, at the place of the
/// first, with the name and value of the last.
fn merged(headers: &[Header]) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for h in headers {
        match out
            .iter_mut()
            .find(|(n, _)| n.to_lowercase() == h.name.to_lowercase())
        {
            Some(entry) => *entry = (h.name.clone(), h.value.clone()),
            None => out.push((h.name.clone(), h.value.clone())),
        }
    }
    out
}

/// The request bytes Node's `https.request(url, { method, headers })` writes, then `write(body)`
/// and `end()`.
pub fn request_bytes(method: &str, target: &str, host: &str, b: &RequestInput) -> Vec<u8> {
    let headers = merged(&b.headers);
    let has = |name: &str| headers.iter().any(|(n, _)| n.eq_ignore_ascii_case(name));
    let with_body = !b.body.is_empty() && method != "GET" && method != "HEAD";
    let chunked_by_default = !matches!(method, "GET" | "HEAD" | "DELETE" | "OPTIONS");
    let mut out = format!("{method} {target} HTTP/1.1\r\n").into_bytes();
    for (n, v) in &headers {
        out.extend(latin1(&format!("{n}: {v}\r\n")));
    }
    if !has("host") {
        out.extend(format!("Host: {host}\r\n").into_bytes());
    }
    if !has("connection") {
        out.extend_from_slice(b"Connection: keep-alive\r\n");
    }
    let framed = has("content-length") || has("transfer-encoding");
    let user_chunked = headers.iter().any(|(n, v)| {
        n.eq_ignore_ascii_case("transfer-encoding") && v.to_lowercase().contains("chunked")
    });
    let mut chunked = user_chunked;
    if !framed && chunked_by_default {
        if with_body {
            out.extend_from_slice(b"Transfer-Encoding: chunked\r\n");
            chunked = true;
        } else {
            out.extend_from_slice(b"Content-Length: 0\r\n");
        }
    }
    out.extend_from_slice(b"\r\n");
    if with_body {
        let body = b.body.as_bytes();
        if chunked {
            out.extend(format!("{:x}\r\n", body.len()).into_bytes());
            out.extend_from_slice(body);
            out.extend_from_slice(b"\r\n0\r\n\r\n");
        } else {
            out.extend_from_slice(body);
        }
    } else if chunked {
        out.extend_from_slice(b"0\r\n\r\n");
    }
    out
}

/// Reads more bytes into `buf`, within Node's idle timeout. Ok(0) at the end of the stream.
async fn fill<S: AsyncRead + Unpin>(stream: &mut S, buf: &mut Vec<u8>) -> R<usize> {
    let mut chunk = [0u8; 16 * 1024];
    let n = tokio::time::timeout(IDLE, stream.read(&mut chunk))
        .await
        .map_err(|_| internal("The API took more than 30 seconds to answer"))?
        .map_err(io_failure)?;
    buf.extend_from_slice(&chunk[..n]);
    Ok(n)
}

/// The body as Node collects it: data events kept while under the cap, every byte counted.
struct Body {
    kept: Vec<u8>,
    size: usize,
}

impl Body {
    fn push(&mut self, bytes: &[u8]) {
        if self.size < MAX_BODY {
            self.kept.extend_from_slice(bytes);
        }
        self.size += bytes.len();
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

async fn read_reply<S: AsyncRead + Unpin>(
    stream: &mut S,
    head_request: bool,
) -> R<(u16, Vec<Header>, Body)> {
    let mut buf = Vec::new();
    loop {
        // The status line and headers.
        let end = loop {
            if let Some(i) = find(&buf, b"\r\n\r\n") {
                break i + 4;
            }
            if fill(stream, &mut buf).await? == 0 {
                return Err(unreachable("socket hang up"));
            }
        };
        let mut slots = [httparse::EMPTY_HEADER; 256];
        let mut res = httparse::Response::new(&mut slots);
        res.parse(&buf[..end])
            .map_err(|e| internal(&format!("Parse Error: {e}")))?;
        let status = res.code.unwrap_or(0);
        let headers: Vec<Header> = res
            .headers
            .iter()
            .map(|h| Header {
                name: h.name.to_lowercase(),
                value: h.value.iter().map(|&b| b as char).collect(),
            })
            .collect();
        buf.drain(..end);
        if (100..200).contains(&status) && status != 101 {
            continue;
        }
        let value = |name: &str| {
            headers
                .iter()
                .filter(|h| h.name == name)
                .map(|h| h.value.clone())
                .collect::<Vec<_>>()
                .join(", ")
        };
        let mut body = Body {
            kept: Vec::new(),
            size: 0,
        };
        if head_request || status == 204 || status == 304 {
            return Ok((status, headers, body));
        }
        if value("transfer-encoding")
            .to_lowercase()
            .contains("chunked")
        {
            loop {
                let line_end = loop {
                    if let Some(i) = find(&buf, b"\r\n") {
                        break i;
                    }
                    if fill(stream, &mut buf).await? == 0 {
                        return Ok((status, headers, body));
                    }
                };
                let line = String::from_utf8_lossy(&buf[..line_end]).to_string();
                let size = usize::from_str_radix(line.split(';').next().unwrap_or("").trim(), 16)
                    .map_err(|_| internal("Parse Error: Invalid character in chunk size"))?;
                buf.drain(..line_end + 2);
                if size == 0 {
                    return Ok((status, headers, body));
                }
                while buf.len() < size + 2 {
                    if fill(stream, &mut buf).await? == 0 {
                        let n = buf.len().min(size);
                        body.push(&buf[..n]);
                        return Ok((status, headers, body));
                    }
                }
                body.push(&buf[..size]);
                buf.drain(..size + 2);
            }
        }
        if let Ok(length) = value("content-length").trim().parse::<usize>() {
            let n = buf.len().min(length);
            body.push(&buf[..n]);
            return drain_rest(stream, length - n, status, headers, body).await;
        }
        // No length: the body runs to the end of the stream.
        loop {
            if !buf.is_empty() {
                body.push(&buf);
                buf.clear();
            }
            if fill(stream, &mut buf).await? == 0 {
                return Ok((status, headers, body));
            }
        }
    }
}

async fn drain_rest<S: AsyncRead + Unpin>(
    stream: &mut S,
    mut left: usize,
    status: u16,
    headers: Vec<Header>,
    mut body: Body,
) -> R<(u16, Vec<Header>, Body)> {
    let mut buf = Vec::new();
    while left > 0 {
        if fill(stream, &mut buf).await? == 0 {
            break;
        }
        let n = buf.len().min(left);
        body.push(&buf[..n]);
        left -= n;
        buf.clear();
    }
    Ok((status, headers, body))
}

/// The first `max` UTF-16 code units of a string, as `String.prototype.slice`.
fn js_slice(text: &str, max: usize) -> String {
    let mut units = 0;
    let mut out = String::new();
    for c in text.chars() {
        units += c.len_utf16();
        if units > max {
            break;
        }
        out.push(c);
    }
    out
}

#[async_trait]
impl Invoker for HttpsInvoker {
    async fn send(&self, url: &str, b: &RequestInput) -> R<Reply> {
        let clients = self.aws.get().await?;
        let started = Instant::now();
        let parsed = url::Url::parse(url).map_err(|_| internal("Invalid URL"))?;
        let host = parsed.host_str().unwrap_or_default().to_owned();
        let port = parsed.port_or_known_default().unwrap_or(443);
        let mut target = parsed.path().to_owned();
        if let Some(q) = parsed.query() {
            target.push('?');
            target.push_str(q);
        }
        if let Some(h) = b.headers.iter().find(|h| !valid_value(&h.value)) {
            return Err(internal(&format!(
                "Invalid character in header content [\"{}\"]",
                h.name
            )));
        }
        let host_header = if port == 443 {
            host.clone()
        } else {
            format!("{host}:{port}")
        };
        let bytes = request_bytes(&b.method, &target, &host_header, b);

        let mut roots = rustls::RootCertStore::empty();
        for cert in CertificateDer::pem_slice_iter(&clients.ca_pem) {
            let cert = cert.map_err(tls_refused)?;
            roots.add(cert).map_err(tls_refused)?;
        }
        let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
        let config = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(tls_refused)?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let name = ServerName::try_from(host.trim_matches(['[', ']']).to_owned())
            .map_err(|_| internal("Invalid URL"))?;

        let tcp = tokio::time::timeout(IDLE, TcpStream::connect((host.as_str(), port)))
            .await
            .map_err(|_| internal("The API took more than 30 seconds to answer"))?
            .map_err(io_failure)?;
        let mut tls = tokio::time::timeout(
            IDLE,
            TlsConnector::from(Arc::new(config)).connect(name, tcp),
        )
        .await
        .map_err(|_| internal("The API took more than 30 seconds to answer"))?
        .map_err(io_failure)?;
        tls.write_all(&bytes).await.map_err(io_failure)?;
        tls.flush().await.map_err(io_failure)?;
        let (status, headers, body) = read_reply(&mut tls, b.method == "HEAD").await?;
        let text = String::from_utf8_lossy(&body.kept).into_owned();
        Ok(Reply {
            status,
            headers,
            body: js_slice(&text, MAX_BODY),
            truncated: body.size > MAX_BODY,
            ms: started.elapsed().as_millis() as u64,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(method: &str, headers: &[(&str, &str)], body: &str) -> RequestInput {
        RequestInput {
            id: "a".into(),
            kind: "http".into(),
            stage: "$default".into(),
            method: method.into(),
            path: "/".into(),
            query: String::new(),
            headers: headers
                .iter()
                .map(|(n, v)| Header {
                    name: (*n).into(),
                    value: (*v).into(),
                })
                .collect(),
            body: body.into(),
        }
    }

    #[test]
    fn writes_requests_as_node() {
        let b = input(
            "GET",
            &[("x-api-key", "k"), ("Origin", "o"), ("X-API-KEY", "k2")],
            "ignored",
        );
        assert_eq!(
            String::from_utf8(request_bytes("GET", "/x?a=1", "127.0.0.1:9397", &b)).unwrap(),
            "GET /x?a=1 HTTP/1.1\r\nX-API-KEY: k2\r\nOrigin: o\r\nHost: 127.0.0.1:9397\r\nConnection: keep-alive\r\n\r\n"
        );
        let b = input("POST", &[], "{\"a\":1}");
        assert_eq!(
            String::from_utf8(request_bytes("POST", "/", "h", &b)).unwrap(),
            "POST / HTTP/1.1\r\nHost: h\r\nConnection: keep-alive\r\nTransfer-Encoding: chunked\r\n\r\n7\r\n{\"a\":1}\r\n0\r\n\r\n"
        );
        let b = input("PUT", &[], "");
        assert!(
            String::from_utf8(request_bytes("PUT", "/", "h", &b))
                .unwrap()
                .ends_with("Content-Length: 0\r\n\r\n")
        );
        assert!(valid_value("caf\u{e9}\t"));
        assert!(!valid_value("line\nbreak"));
        assert_eq!(js_slice("a😀b", 2), "a");
    }
}
