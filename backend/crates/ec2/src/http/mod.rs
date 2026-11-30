//! `/api/v1/ec2/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, patch, post},
};

use crate::Ec2UseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct Ec2State {
    pub use_cases: Ec2UseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    Ec2State: FromRef<S>,
{
    Router::new()
        .route(
            "/instances",
            get(handlers::list_instances).post(handlers::launch),
        )
        .route("/instances/actions", post(handlers::run_action))
        .route("/instances/{id}", get(handlers::get_instance))
        .route("/instances/{id}/type", patch(handlers::change_type))
        .route("/instances/{id}/console", get(handlers::get_console))
        .route("/images", get(handlers::list_images))
        .route("/instance-types", get(handlers::list_types))
        .route(
            "/key-pairs",
            get(handlers::list_key_pairs)
                .post(handlers::create_key_pair)
                .delete(handlers::delete_key_pair),
        )
        .route("/launch-templates", get(handlers::list_templates))
        .route("/launch-templates/{id}", get(handlers::get_template))
        .route(
            "/launch-templates/{id}/launch",
            post(handlers::launch_from_template),
        )
}
