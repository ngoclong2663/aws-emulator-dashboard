use super::KmsUseCases;
use crate::{
    domain::{KeyDetails, rules},
    error::KmsError,
};

impl KmsUseCases {
    /// With its aliases, policy, rotation and its history, grants and tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_key(&self, id: &str) -> Result<KeyDetails, KmsError> {
        let work = async {
            let m = self.describe(id).await?;
            let key_id = m.key_id.as_str();
            let rotation = async {
                if rules::rotation_applies(&m) {
                    self.store.rotation_status(key_id).await
                } else {
                    None
                }
            };
            let (aliases, policy, rotation, mut rotations, mut grants, mut tags) = tokio::join!(
                self.store.aliases(Some(key_id)),
                self.store.policy(key_id),
                rotation,
                self.store.rotations(key_id),
                self.store.grants(key_id),
                self.store.tags(key_id),
            );
            let names = aliases?.into_iter().map(|a| a.name).collect();
            rotations.sort_by(|a, b| {
                let date = |r: &crate::domain::Rotation| r.date.clone().unwrap_or_default();
                date(a)
                    .cmp(&date(b))
                    .then_with(|| a.material_id.cmp(&b.material_id))
            });
            grants.sort_by(|a, b| a.id.cmp(&b.id));
            tags.sort_by(|a, b| a.key.cmp(&b.key));
            let on = rotation.as_ref().filter(|r| r.enabled);
            Ok(KeyDetails {
                key: rules::key_of(&m, names, rotation.as_ref().map(|r| r.enabled)),
                policy,
                rotation_period_days: on.and_then(|r| r.period_days),
                next_rotation: on.and_then(|r| r.next.clone()),
                rotations,
                grants,
                tags,
                encryption_algorithms: m.encryption_algorithms.clone(),
                signing_algorithms: m.signing_algorithms.clone(),
            })
        };
        work.await.map_err(KmsError::worded)
    }
}
