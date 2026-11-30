//! DynamoDB use cases: one per file, all methods on [`DynamoDbUseCases`].

use std::sync::Arc;

use crate::ports::out::TableStore;

mod count_items;
mod create_table;
mod delete_items;
mod delete_table;
mod get_table;
mod list_tables;
mod put_item;
mod query_items;
mod scan_items;
mod table_settings;

pub use query_items::QueryInput;

#[derive(Clone)]
pub struct DynamoDbUseCases {
    store: Arc<dyn TableStore>,
}

impl DynamoDbUseCases {
    pub fn new(store: Arc<dyn TableStore>) -> Self {
        Self { store }
    }
}
