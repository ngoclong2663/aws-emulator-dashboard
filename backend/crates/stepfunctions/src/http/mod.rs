//! `/api/v1/stepfunctions/...`: the same routes and JSON as the Next.js Route Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::StepFunctionsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct StepFunctionsState {
    pub use_cases: StepFunctionsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    StepFunctionsState: FromRef<S>,
{
    Router::new()
        .route(
            "/state-machines",
            get(handlers::list_machines)
                .put(handlers::put_machine)
                .delete(handlers::delete_machine),
        )
        .route("/state-machines/detail", get(handlers::get_machine))
        .route("/executions", post(handlers::start_execution))
        .route("/executions/detail", get(handlers::get_execution))
        .route("/executions/stop", post(handlers::stop_execution))
        .route("/executions/redrive", post(handlers::redrive_execution))
        .route("/task-token", post(handlers::send_token))
        .route("/test-state", post(handlers::test_state))
}
