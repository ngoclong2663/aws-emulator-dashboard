//! Lambda use cases, all methods on [`LambdaUseCases`].

use std::sync::Arc;

use crate::ports::out::FunctionStore;

pub(crate) mod check_code;
mod create_function;
mod delete_function;
mod get_function;
mod invoke_function;
mod list_functions;
mod read_function;
mod update_code;

#[derive(Clone)]
pub struct LambdaUseCases {
    store: Arc<dyn FunctionStore>,
}

impl LambdaUseCases {
    pub fn new(store: Arc<dyn FunctionStore>) -> Self {
        Self { store }
    }
}
