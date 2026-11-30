//! `/api/v1/dynamodb/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post, put},
};

use crate::DynamoDbUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct DynamoDbState {
    pub use_cases: DynamoDbUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    DynamoDbState: FromRef<S>,
{
    Router::new()
        .route(
            "/tables",
            get(handlers::list_tables).post(handlers::create_table),
        )
        .route(
            "/tables/{table}",
            get(handlers::get_table).delete(handlers::delete_table),
        )
        .route("/partiql", post(handlers::execute))
        .route(
            "/tables/{table}/indexes",
            post(handlers::create_index).delete(handlers::delete_index),
        )
        .route(
            "/tables/{table}/ttl",
            get(handlers::get_ttl).put(handlers::set_ttl),
        )
        .route("/tables/{table}/stream", put(handlers::set_stream))
        .route("/tables/{table}/protection", put(handlers::set_protection))
        .route("/tables/{table}/count", post(handlers::count_items))
        .route("/tables/{table}/scan", post(handlers::scan_items))
        .route("/tables/{table}/query", post(handlers::query_items))
        .route(
            "/tables/{table}/items",
            put(handlers::put_item).delete(handlers::delete_items),
        )
}
