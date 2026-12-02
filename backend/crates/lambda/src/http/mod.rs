//! `/api/v1/lambda/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::{DefaultBodyLimit, FromRef},
    routing::{get, post, put},
};

use crate::LambdaUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct LambdaState {
    pub use_cases: LambdaUseCases,
}

/// An event of 1 MiB is checked by the handler, and answers in the error contract.
const INVOKE_BODY_LIMIT: usize = 4 * 1024 * 1024;

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    LambdaState: FromRef<S>,
{
    Router::new()
        .route(
            "/functions",
            get(handlers::list_functions)
                // The zip is size-checked while it streams, so the global body limit is off here.
                .post(handlers::create_function)
                .layer(DefaultBodyLimit::disable())
                .delete(handlers::delete_function),
        )
        .route("/functions/detail", get(handlers::get_function))
        .route("/functions/env", get(handlers::get_environment))
        .route("/functions/log", get(handlers::get_log))
        .route(
            "/functions/code",
            put(handlers::update_code).layer(DefaultBodyLimit::disable()),
        )
        .route(
            "/functions/invoke",
            post(handlers::invoke_function).layer(DefaultBodyLimit::max(INVOKE_BODY_LIMIT)),
        )
        .route("/sources", get(handlers::list_source_triggers))
}
