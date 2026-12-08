use std::{sync::Arc, time::Duration};

use axum::{
    Router,
    http::{HeaderName, HeaderValue, Method, StatusCode, header},
    routing::get,
};
use tower::ServiceBuilder;
use tower_governor::{GovernorLayer, governor::GovernorConfigBuilder};
use tower_http::{
    cors::CorsLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

use crate::{config::AppConfig, health, state::AppState};

const REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");

pub fn build(state: AppState, config: &AppConfig) -> anyhow::Result<Router> {
    let api = Router::new()
        .route("/health", get(health::handler))
        .nest("/s3", s3::router())
        .nest("/dynamodb", dynamodb::router())
        .nest("/iam", iam::router())
        .nest("/sqs", sqs::router())
        .nest("/ssm", ssm::router())
        .nest("/secrets", secrets::router())
        .nest("/vpc", vpc::router())
        .nest("/ec2", ec2::router())
        .nest("/elb", elb::router())
        .nest("/rds", rds::router())
        .nest("/elasticache", elasticache::router())
        .nest("/events", events::router())
        .nest("/scheduler", events::scheduler_router())
        .nest("/lambda", lambda::router())
        .nest("/tags", tags::router())
        .nest("/sns", sns::router())
        .nest("/kinesis", kinesis::router())
        .nest("/kms", kms::router())
        .nest("/route53", route53::router())
        .nest("/cloudfront", cloudfront::router())
        .nest("/cloudwatch", cloudwatch::router())
        .nest("/logs", logs::router())
        .nest("/autoscaling", autoscaling::router())
        .nest("/apigateway", apigateway::router())
        .nest("/stepfunctions", stepfunctions::router())
        .nest("/cognito", cognito::router())
        .nest("/cloudtrail", cloudtrail::router())
        .nest("/config", awsconfig::router())
        .nest("/glue", glue::router())
        .nest("/athena", athena::router())
        .nest("/backup", backup::router())
        .nest("/cost", tags::cost_router());

    // Protects the emulator (2 GiB of memory) from runaway loops: 100 requests/s per client, bursts of 300.
    let governor = Arc::new(
        GovernorConfigBuilder::default()
            .per_millisecond(10)
            .burst_size(300)
            .finish()
            .ok_or_else(|| anyhow::anyhow!("invalid rate-limit settings"))?,
    );

    let cors = CorsLayer::new()
        .allow_origin(config.cors_origin.parse::<HeaderValue>()?)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT])
        .allow_credentials(true);

    Ok(Router::new()
        .nest("/api/v1", api)
        .layer(
            ServiceBuilder::new()
                .layer(SetRequestIdLayer::new(REQUEST_ID, MakeRequestUuid))
                .layer(TraceLayer::new_for_http())
                .layer(PropagateRequestIdLayer::new(REQUEST_ID))
                .layer(cors)
                .layer(GovernorLayer::new(governor))
                .layer(TimeoutLayer::with_status_code(
                    StatusCode::REQUEST_TIMEOUT,
                    Duration::from_secs(120),
                )),
        )
        .with_state(state))
}
