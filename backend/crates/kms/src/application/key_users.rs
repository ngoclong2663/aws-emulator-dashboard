use futures::future::join_all;

use super::KmsUseCases;
use crate::{
    domain::{KeyUsers, Service, rules},
    error::KmsError,
};

impl KmsUseCases {
    /// Every resource whose service reports this key, by ID, ARN, alias name or alias ARN. A
    /// resource that names no key but is encrypted uses the service's AWS managed key (aws/s3,
    /// aws/secretsmanager, aws/ssm…), as on AWS.
    #[tracing::instrument(skip(self))]
    pub async fn key_users(&self, id: &str) -> Result<KeyUsers, KmsError> {
        let work = async {
            let m = self.describe(id).await?;
            let aliases = self.store.aliases(Some(&m.key_id)).await?;
            let names = rules::names_of(&m, &aliases);
            let reads = Service::ALL.map(|s| async move { (s, self.store.reported(s).await) });
            let mut users = Vec::new();
            let mut unreadable = Vec::new();
            for (service, read) in join_all(reads).await {
                match read {
                    Ok(found) => users.extend(
                        found
                            .into_iter()
                            .filter(|r| rules::uses(r.key.as_deref(), &names))
                            .map(|r| r.user),
                    ),
                    Err(_) => unreadable.push(service.label().to_owned()),
                }
            }
            users.sort_by(|a, b| {
                (a.service.as_str(), a.kind.as_str(), a.name.as_str()).cmp(&(
                    b.service.as_str(),
                    b.kind.as_str(),
                    b.name.as_str(),
                ))
            });
            unreadable.sort();
            Ok(KeyUsers { users, unreadable })
        };
        work.await.map_err(KmsError::worded)
    }
}
