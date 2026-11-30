use super::{VpcUseCases, check_id};
use crate::{
    domain::{NewRule, rules},
    error::VpcError,
};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_rule(&self, group: &str, rule: NewRule) -> Result<String, VpcError> {
        check_id("id", "sg", group)?;
        rules::validate_rule(&rule).map_err(|(field, m)| VpcError::field(field, m))?;
        self.store.create_rule(group, &rule).await
    }
}
