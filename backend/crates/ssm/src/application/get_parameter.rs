use super::SsmUseCases;
use crate::{
    domain::{Parameter, Tag},
    error::SsmError,
};

impl SsmUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_parameter(&self, name: &str) -> Result<(Parameter, Vec<Tag>), SsmError> {
        let parameter = self.describe_one(name).await?;
        let tags = self.store.tags(name).await?;
        Ok((parameter, tags))
    }
}
