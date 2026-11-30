use tracing_subscriber::{EnvFilter, fmt};

/// `RUST_LOG` controls the level; defaults to info for this service and warn for dependencies.
pub fn init() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("warn,emulator_console_api=info,shared=info,s3=info,dynamodb=info,iam=info,sqs=info,ssm=info,secrets=info,vpc=info,ec2=info,tower_http=info"));
    fmt()
        .with_env_filter(filter)
        .with_target(false)
        .compact()
        .init();
}
