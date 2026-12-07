//! Kinesis use cases, all methods on [`KinesisUseCases`].

use std::sync::Arc;

use crate::ports::out::StreamStore;

mod get_stream;
mod list_streams;
mod put_record;
mod read_records;
mod update_stream;

#[derive(Clone)]
pub struct KinesisUseCases {
    store: Arc<dyn StreamStore>,
}

impl KinesisUseCases {
    pub fn new(store: Arc<dyn StreamStore>) -> Self {
        Self { store }
    }
}
