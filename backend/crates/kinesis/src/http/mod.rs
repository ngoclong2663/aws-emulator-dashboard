//! `/api/v1/kinesis/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::KinesisUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct KinesisState {
    pub use_cases: KinesisUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    KinesisState: FromRef<S>,
{
    Router::new()
        .route(
            "/streams",
            get(handlers::list_streams).put(handlers::update_stream),
        )
        .route("/streams/detail", get(handlers::get_stream))
        .route("/put", post(handlers::put_record))
        .route("/read", post(handlers::read_records))
}
