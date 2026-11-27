//! `/api/v1/s3/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::{DefaultBodyLimit, FromRef},
    routing::{get, post},
};

use crate::S3UseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct S3State {
    pub use_cases: S3UseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    S3State: FromRef<S>,
{
    Router::new()
        .route(
            "/buckets",
            get(handlers::list_buckets).post(handlers::create_bucket),
        )
        .route(
            "/buckets/{bucket}",
            axum::routing::delete(handlers::delete_bucket),
        )
        .route("/buckets/{bucket}/empty", post(handlers::empty_bucket))
        .route(
            "/buckets/{bucket}/objects",
            get(handlers::list_objects)
                // Each file is size-checked while it streams, so the global body limit is off here.
                .post(handlers::upload_objects)
                .layer(DefaultBodyLimit::disable())
                .delete(handlers::delete_objects),
        )
        .route("/buckets/{bucket}/folders", post(handlers::create_folder))
        .route("/buckets/{bucket}/object", get(handlers::download))
        .route(
            "/buckets/{bucket}/object/details",
            get(handlers::object_details),
        )
        .route(
            "/buckets/{bucket}/object/preview",
            get(handlers::object_preview),
        )
}
