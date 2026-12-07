//! `/api/v1/kms/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::KmsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct KmsState {
    pub use_cases: KmsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    KmsState: FromRef<S>,
{
    Router::new()
        .route("/keys", get(handlers::list_keys))
        .route("/keys/detail", get(handlers::get_key))
        .route("/keys/used-by", get(handlers::key_users))
        .route("/keys/state", post(handlers::set_key_state))
        .route("/keys/rotation", post(handlers::set_rotation))
        .route("/keys/rotate", post(handlers::rotate_now))
        .route(
            "/keys/deletion",
            post(handlers::schedule_deletion).delete(handlers::cancel_deletion),
        )
        .route("/encrypt", post(handlers::encrypt))
        .route("/decrypt", post(handlers::decrypt))
        .route("/data-key", post(handlers::data_key))
}
