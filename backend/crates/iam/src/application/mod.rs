//! IAM use cases: one per file, all methods on [`IamUseCases`].

use std::sync::Arc;

use crate::ports::out::IdentityStore;

mod attach_role_policies;
mod attach_user_policies;
mod create_access_key;
mod create_policy;
mod create_role;
mod create_user;
mod delete_access_key;
mod delete_policy;
mod delete_role;
mod delete_user;
mod detach_role_policy;
mod detach_user_policy;
mod get_policy;
mod get_role;
mod get_user;
mod groups;
mod inline_policies;
mod list_policies;
mod list_roles;
mod list_users;
mod policy_versions;
mod simulate;
mod update_access_key;

#[derive(Clone)]
pub struct IamUseCases {
    store: Arc<dyn IdentityStore>,
}

impl IamUseCases {
    pub fn new(store: Arc<dyn IdentityStore>) -> Self {
        Self { store }
    }
}
