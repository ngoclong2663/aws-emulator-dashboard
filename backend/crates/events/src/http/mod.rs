//! `/api/v1/events/...` and `/api/v1/scheduler/...`: the same routes and JSON as the Next.js Route
//! Handlers.

use axum::{
    Router,
    extract::FromRef,
    routing::{get, post},
};

use crate::EventsUseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct EventsState {
    pub use_cases: EventsUseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    EventsState: FromRef<S>,
{
    Router::new()
        .route("/buses", get(handlers::list_buses))
        .route("/rules", get(handlers::list_rules))
        .route("/rules/detail", get(handlers::get_rule))
        .route("/rules/input", get(handlers::get_rule_input))
        .route("/archives", get(handlers::list_archives))
        .route("/match", post(handlers::match_event))
        .route("/send", post(handlers::send_event))
}

pub fn scheduler_router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    EventsState: FromRef<S>,
{
    Router::new()
        .route("/schedules", get(handlers::list_schedules))
        .route("/schedules/detail", get(handlers::get_schedule))
        .route("/schedules/input", get(handlers::get_schedule_input))
}
