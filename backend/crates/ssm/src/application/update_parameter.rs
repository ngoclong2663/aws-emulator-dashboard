use super::SsmUseCases;
use crate::{
    domain::{ParameterUpdate, PutParameter},
    error::SsmError,
};

impl SsmUseCases {
    /// Every save is a new version. Overwrite would also create, so the parameter must exist first.
    #[tracing::instrument(skip(self, update))]
    pub async fn update_parameter(
        &self,
        name: &str,
        update: ParameterUpdate,
    ) -> Result<i64, SsmError> {
        let current = self.describe_one(name).await?;
        self.store
            .put(PutParameter {
                name: name.to_owned(),
                kind: current.kind,
                tier: update.tier.unwrap_or(current.tier),
                value: update.value,
                description: update.description,
                tags: Vec::new(),
                overwrite: true,
            })
            .await
    }
}
