use figment::{
    Figment,
    providers::{Env, Serialized},
};
use serde::{Deserialize, Serialize};
use shared::aws::EmulatorSettings;

/// Every setting, from the same environment variables as the Next.js console
/// (EMULATOR_HOST, EMULATOR_PORT, EMULATOR_REGION, EMULATOR_FILES_DIR, S3_MAX_UPLOAD_MB)
/// plus BACKEND_BIND, BACKEND_PORT and CORS_ORIGIN.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub backend_bind: String,
    pub backend_port: u16,
    /// The console's origin, allowed by CORS.
    pub cors_origin: String,
    #[serde(flatten)]
    pub emulator: EmulatorSettings,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            backend_bind: "127.0.0.1".into(),
            backend_port: 8080,
            cors_origin: "http://localhost:3000".into(),
            emulator: EmulatorSettings::default(),
        }
    }
}

impl AppConfig {
    pub fn load() -> anyhow::Result<Self> {
        Ok(Figment::from(Serialized::defaults(AppConfig::default()))
            .merge(Env::raw().only(&[
                "BACKEND_BIND",
                "BACKEND_PORT",
                "CORS_ORIGIN",
                "EMULATOR_HOST",
                "EMULATOR_PORT",
                "EMULATOR_REGION",
                "EMULATOR_FILES_DIR",
                "S3_MAX_UPLOAD_MB",
            ]))
            .extract()?)
    }
}
