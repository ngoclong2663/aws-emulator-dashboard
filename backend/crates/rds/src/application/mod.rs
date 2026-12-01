//! RDS use cases, all methods on [`RdsUseCases`].

use std::sync::Arc;

use crate::{
    domain::{Event, Pair, rules},
    error::RdsError,
    ports::out::DatabaseStore,
};

mod create_database;
mod delete_instance;
mod get_database;
mod list_databases;
mod list_options;
mod list_others;
mod modify_instance;
mod network;
mod run_action;
mod snapshots;

#[derive(Clone)]
pub struct RdsUseCases {
    store: Arc<dyn DatabaseStore>,
}

impl RdsUseCases {
    pub fn new(store: Arc<dyn DatabaseStore>) -> Self {
        Self { store }
    }
}

fn check(ok: bool, field: &'static str, message: &'static str) -> Result<(), RdsError> {
    if ok {
        Ok(())
    } else {
        Err(RdsError::field(field, message))
    }
}

fn check_id(id: &str) -> Result<(), RdsError> {
    let ok = rules::is_identifier(id);
    check(ok, "id", "Not a database identifier")
}

fn sorted(mut pairs: Vec<Pair>) -> Vec<Pair> {
    pairs.sort_by(|a, b| a.key.cmp(&b.key));
    pairs
}

fn newest_first(mut events: Vec<Event>) -> Vec<Event> {
    events.reverse();
    events.sort_by(|a, b| b.at.cmp(&a.at));
    events
}
