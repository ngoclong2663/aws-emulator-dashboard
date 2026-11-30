use super::Ec2UseCases;
use crate::{
    domain::{Images, InstanceType, LaunchTemplate, rules},
    error::Ec2Error,
};

/// What the launch form and the lists choose from.
impl Ec2UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_images(&self, search: &str) -> Result<Images, Ec2Error> {
        let (images, latest) = tokio::join!(self.store.images(), self.store.latest_image());
        let mut images = images?;
        images.retain(|i| rules::matches_search(i, search));
        images.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(Images { latest, images })
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_types(&self) -> Result<Vec<InstanceType>, Ec2Error> {
        let mut types = self.store.types(&rules::FAMILIES).await?;
        rules::sort_types(&mut types);
        Ok(types)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_templates(&self) -> Result<Vec<LaunchTemplate>, Ec2Error> {
        let mut templates = self.store.templates().await?;
        templates.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(templates)
    }
}
