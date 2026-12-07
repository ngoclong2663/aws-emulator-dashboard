//! `/api/v1/sns/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::SnsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct SnsState {
    pub use_cases: SnsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    SnsState: FromRef<S>,
{
    Router::new()
        .route("/topics", get(handlers::list_topics))
        .route("/topics/detail", get(handlers::get_topic))
        .route("/publish", post(handlers::publish))
        .route(
            "/subscriptions",
            put(handlers::update_subscription).delete(handlers::unsubscribe),
        )
}
