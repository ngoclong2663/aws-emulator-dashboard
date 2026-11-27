//! `/api/v1/sqs/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::SqsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct SqsState {
    pub use_cases: SqsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    SqsState: FromRef<S>,
{
    Router::new()
        .route(
            "/queues",
            get(handlers::list_queues).post(handlers::create_queue),
        )
        .route(
            "/queues/{name}",
            get(handlers::get_queue).delete(handlers::delete_queue),
        )
        .route("/queues/{name}/purge", post(handlers::purge_queue))
        .route(
            "/queues/{name}/messages",
            post(handlers::send_message).delete(handlers::delete_messages),
        )
        .route(
            "/queues/{name}/messages/receive",
            post(handlers::receive_messages),
        )
        .route(
            "/queues/{name}/redrive",
            post(handlers::start_redrive).get(handlers::redrive_status),
        )
}
