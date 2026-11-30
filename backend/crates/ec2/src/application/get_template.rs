use super::{Ec2UseCases, check_template_id};
use crate::{domain::TemplateDetails, error::Ec2Error};

impl Ec2UseCases {
    /// With every version, newest first.
    #[tracing::instrument(skip(self))]
    pub async fn get_template(&self, id: &str) -> Result<TemplateDetails, Ec2Error> {
        check_template_id(id)?;
        let template = self.store.template(id).await?;
        let mut versions = self.store.template_versions(id).await?;
        versions.sort_by_key(|v| std::cmp::Reverse(v.version));
        Ok(TemplateDetails { template, versions })
    }
}
