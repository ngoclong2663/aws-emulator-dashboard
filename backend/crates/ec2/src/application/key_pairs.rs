use super::Ec2UseCases;
use crate::{
    domain::{KeyPair, NewKeyPair, rules},
    error::Ec2Error,
};

impl Ec2UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_key_pairs(&self) -> Result<Vec<KeyPair>, Ec2Error> {
        let mut pairs = self.store.key_pairs().await?;
        pairs.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(pairs)
    }

    /// The private key is in this answer and nowhere else.
    #[tracing::instrument(skip(self))]
    pub async fn create_key_pair(&self, name: &str, ed25519: bool) -> Result<NewKeyPair, Ec2Error> {
        rules::validate_key_name(name).map_err(|m| Ec2Error::field("name", m))?;
        self.store.create_key_pair(name, ed25519).await
    }

    /// EC2 reports success for a missing key pair, so it is looked up first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_key_pair(&self, name: &str) -> Result<(), Ec2Error> {
        if !self.store.key_pairs().await?.iter().any(|k| k.name == name) {
            return Err(Ec2Error::KeyPairNotFound);
        }
        self.store.delete_key_pair(name).await
    }
}
