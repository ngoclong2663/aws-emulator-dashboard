use super::Ec2UseCases;
use crate::{
    domain::{Launch, rules},
    error::Ec2Error,
};

impl Ec2UseCases {
    /// The emulator launches what AWS refuses (measured): unknown images and subnets, root volumes
    /// smaller than the image, and types of another architecture. So these are checked first.
    #[tracing::instrument(skip_all)]
    pub async fn launch(&self, launch: Launch) -> Result<Vec<String>, Ec2Error> {
        const NO_IMAGE: &str = "The image does not exist";
        rules::validate_launch(&launch)?;
        let image = self
            .store
            .image(&launch.image_id)
            .await
            .map_err(|e| e.or_field("InvalidAMIID", "imageId", NO_IMAGE))?
            .ok_or_else(|| Ec2Error::field("imageId", NO_IMAGE))?;
        let supported = self.architectures_of(&launch.instance_type).await?;
        rules::check_architecture(&supported, &image.architecture, "the image")?;
        self.require_subnet(&launch.subnet_id).await?;
        rules::check_volume(&image, launch.volume_size)?;
        let mut ids = self.store.run(&launch, &image.root_device).await?;
        ids.sort();
        Ok(ids)
    }
}
