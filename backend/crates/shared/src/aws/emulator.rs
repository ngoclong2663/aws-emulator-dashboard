use std::{path::PathBuf, time::Duration};

use serde::{Deserialize, Serialize};

use super::clients::AwsClients;

/// Where the emulator is. Same environment variables as the Next.js console.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmulatorSettings {
    /// Keep 127.0.0.1: with "localhost" S3 requests use virtual-hosted names the certificate rejects.
    pub emulator_host: String,
    pub emulator_port: u16,
    pub emulator_region: String,
    /// Defaults to `$HOME/.aws/emulator/<port>`.
    pub emulator_files_dir: Option<PathBuf>,
    /// Largest file the console accepts for upload, in MiB.
    pub s3_max_upload_mb: u64,
}

impl Default for EmulatorSettings {
    fn default() -> Self {
        Self {
            emulator_host: "127.0.0.1".into(),
            emulator_port: 9297,
            emulator_region: "us-east-1".into(),
            emulator_files_dir: None,
            s3_max_upload_mb: 64,
        }
    }
}

impl EmulatorSettings {
    pub fn endpoint_url(&self) -> String {
        format!("https://{}:{}", self.emulator_host, self.emulator_port)
    }
    pub fn files_dir(&self) -> PathBuf {
        self.emulator_files_dir.clone().unwrap_or_else(|| {
            let home = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("/"));
            home.join(".aws")
                .join("emulator")
                .join(self.emulator_port.to_string())
        })
    }
    pub fn credentials_file(&self) -> PathBuf {
        self.files_dir().join("emulator_credentials")
    }
    pub fn ca_file(&self) -> PathBuf {
        self.files_dir().join("ca.pem")
    }
    pub fn max_upload_bytes(&self) -> u64 {
        self.s3_max_upload_mb * 1024 * 1024
    }
}

#[derive(Debug, thiserror::Error)]
pub enum EmulatorFilesError {
    #[error("emulator files not found in {0}: is the emulator running?")]
    Missing(PathBuf),
    #[error("the emulator credentials file is malformed")]
    Malformed,
    #[error("could not build the HTTP client for the emulator: {0}")]
    Tls(String),
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HealthStatus {
    Connected,
    NotRunning,
    AuthError,
}

/// Same shape as `TEmulatorHealth` in the frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub status: HealthStatus,
    pub endpoint: String,
    pub region: String,
    pub files_dir: String,
    pub account_id: Option<String>,
    pub arn: Option<String>,
    pub message: Option<String>,
    pub checked_at: String,
}

/// Files present, `/__admin/health` answers, and STS accepts the credentials.
pub async fn check_health(clients: &AwsClients) -> Health {
    let settings = clients.settings();
    let mut health = Health {
        status: HealthStatus::NotRunning,
        endpoint: settings.endpoint_url(),
        region: settings.emulator_region.clone(),
        files_dir: settings.files_dir().display().to_string(),
        account_id: None,
        arn: None,
        message: None,
        checked_at: now_iso(),
    };

    let current = match clients.get().await {
        Ok(c) => c,
        Err(_) => {
            health.message = Some("No emulator files found".into());
            return health;
        }
    };

    if !ping(&settings.endpoint_url(), &current.ca_pem).await {
        health.message = Some("The health check did not answer".into());
        return health;
    }

    match current.sts.get_caller_identity().send().await {
        Ok(identity) => {
            health.status = HealthStatus::Connected;
            health.account_id = identity.account().map(str::to_owned);
            health.arn = identity.arn().map(str::to_owned);
        }
        Err(err) => {
            health.status = HealthStatus::AuthError;
            health.message = Some(super::aws_failure(err).message);
        }
    }
    health
}

async fn ping(endpoint: &str, ca_pem: &[u8]) -> bool {
    let Ok(cert) = reqwest::Certificate::from_pem(ca_pem) else {
        return false;
    };
    let Ok(client) = reqwest::Client::builder()
        .add_root_certificate(cert)
        .tls_built_in_root_certs(false)
        .timeout(Duration::from_millis(1500))
        .build()
    else {
        return false;
    };
    matches!(client.get(format!("{endpoint}/__admin/health")).send().await, Ok(res) if res.status().is_success())
}

/// Current time as RFC 3339 with milliseconds, like JavaScript's toISOString().
/// Milliseconds since the Unix epoch as RFC 3339 with milliseconds.
pub fn iso_from_millis(millis: i64) -> String {
    aws_smithy_types_iso(Duration::from_millis(millis.max(0) as u64))
}

/// Nanoseconds since the Unix epoch. Rounded to milliseconds like the JavaScript SDK does, and not
/// truncated: the emulator sends microseconds.
pub fn iso_from_nanos(nanos: i128) -> String {
    let rounded = (nanos + 500_000).div_euclid(1_000_000);
    iso_from_millis(i64::try_from(rounded).unwrap_or(i64::MAX))
}

/// Current time as RFC 3339 with milliseconds.
pub fn now_iso() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    aws_smithy_types_iso(now)
}

fn aws_smithy_types_iso(since_epoch: Duration) -> String {
    // RFC 3339 with milliseconds, like JavaScript's toISOString().
    let secs = since_epoch.as_secs() as i64;
    let millis = since_epoch.subsec_millis();
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if mo <= 2 { y + 1 } else { y };
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}.{millis:03}Z")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_to_the_nearest_millisecond() {
        let at = |nanos: i128| iso_from_nanos(10_000_000_000 + nanos);
        assert_eq!(at(884_680_000), "1970-01-01T00:00:10.885Z");
        assert_eq!(at(913_053_000), "1970-01-01T00:00:10.913Z");
        assert_eq!(at(999_900_000), "1970-01-01T00:00:11.000Z");
        assert_eq!(at(0), "1970-01-01T00:00:10.000Z");
    }
}
