use async_trait::async_trait;

use crate::{
    domain::{
        Action, Image, Instance, InstanceType, KeyPair, Launch, LaunchTemplate, NewKeyPair,
        StateChange, StatusChecks, TemplateLaunch, TemplateVersion, Volume,
    },
    error::Ec2Error,
};

type R<T> = Result<T, Ec2Error>;

/// What the module needs from EC2. Lists are unsorted.
#[async_trait]
pub trait ComputeStore: Send + Sync + 'static {
    async fn instances(&self) -> R<Vec<Instance>>;
    async fn instance(&self, id: &str) -> R<Instance>;
    async fn status(&self, id: &str) -> R<StatusChecks>;
    async fn volumes(&self, id: &str) -> R<Vec<Volume>>;
    async fn user_data(&self, id: &str) -> R<Option<String>>;
    async fn termination_protection(&self, id: &str) -> R<bool>;
    async fn console(&self, id: &str) -> R<String>;
    /// EC2 applies an action to every instance or to none.
    async fn act(&self, action: Action, ids: &[String]) -> R<Vec<StateChange>>;
    async fn set_type(&self, id: &str, instance_type: &str) -> R<()>;

    /// EBS-backed images.
    async fn images(&self) -> R<Vec<Image>>;
    async fn image(&self, id: &str) -> R<Option<Image>>;
    /// The latest Amazon Linux 2023, if AWS's public parameter answers.
    async fn latest_image(&self) -> Option<String>;
    async fn types(&self, families: &[&str]) -> R<Vec<InstanceType>>;
    async fn architectures(&self, instance_type: &str) -> R<Vec<String>>;
    async fn subnet_exists(&self, id: &str) -> R<bool>;

    /// Returns the new instance IDs.
    async fn run(&self, launch: &Launch, root_device: &str) -> R<Vec<String>>;
    async fn run_template(&self, launch: &TemplateLaunch) -> R<Vec<String>>;

    async fn key_pairs(&self) -> R<Vec<KeyPair>>;
    async fn create_key_pair(&self, name: &str, ed25519: bool) -> R<NewKeyPair>;
    async fn delete_key_pair(&self, name: &str) -> R<()>;

    async fn templates(&self) -> R<Vec<LaunchTemplate>>;
    async fn template(&self, id: &str) -> R<LaunchTemplate>;
    async fn template_versions(&self, id: &str) -> R<Vec<TemplateVersion>>;
}
