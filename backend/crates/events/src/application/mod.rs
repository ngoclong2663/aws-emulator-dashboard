//! EventBridge use cases, all methods on [`EventsUseCases`].

use std::sync::Arc;

use crate::ports::out::EventStore;

mod get_rule;
mod list_archives;
mod list_buses;
mod list_rules;
mod match_event;
mod schedules;
mod send_event;

#[derive(Clone)]
pub struct EventsUseCases {
    store: Arc<dyn EventStore>,
}

impl EventsUseCases {
    pub fn new(store: Arc<dyn EventStore>) -> Self {
        Self { store }
    }
}
