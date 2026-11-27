//! Emulator Console API: the `/api/v1` contract in Rust (pdm/epic4_rust_backend).

use std::net::SocketAddr;

use tokio::net::TcpListener;

mod bootstrap;
mod config;
mod health;
mod router;
mod shutdown;
mod state;
mod telemetry;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let config = config::AppConfig::load()?;
    telemetry::init();

    let state = bootstrap::build_state(&config);
    let app = router::build(state, &config)?;

    let listener = TcpListener::bind((config.backend_bind.as_str(), config.backend_port)).await?;
    tracing::info!(addr = %listener.local_addr()?, emulator = %config.emulator.endpoint_url(), "listening");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown::signal())
    .await?;
    Ok(())
}
