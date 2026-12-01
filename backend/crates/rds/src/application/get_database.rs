use super::{RdsUseCases, check, check_id, newest_first, sorted};
use crate::{
    domain::{ClusterDetails, InstanceDetails, Kind},
    error::RdsError,
};

impl RdsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_instance(&self, id: &str) -> Result<InstanceDetails, RdsError> {
        check_id(id)?;
        let mut info = self.store.instance(id).await?;
        let (events, mut logs) =
            tokio::try_join!(self.store.events(id, Kind::Instance), self.store.logs(id))?;
        info.subnet_ids.sort();
        info.security_group_ids.sort();
        info.replicas.sort();
        info.tags = sorted(info.tags);
        logs.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(InstanceDetails {
            info,
            events: newest_first(events),
            logs,
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_cluster(&self, id: &str) -> Result<ClusterDetails, RdsError> {
        check_id(id)?;
        let mut info = self.store.cluster(id).await?;
        let (groups, events) = tokio::try_join!(
            self.store.subnet_groups(),
            self.store.events(id, Kind::Cluster)
        )?;
        info.place(&groups);
        info.cluster.members.sort();
        info.security_group_ids.sort();
        info.tags = sorted(info.tags);
        Ok(ClusterDetails {
            info,
            events: newest_first(events),
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_log(&self, id: &str, file: &str) -> Result<String, RdsError> {
        check_id(id)?;
        let ok = (1..=1024).contains(&file.len());
        check(ok, "file", "file is required")?;
        self.store.log(id, file).await
    }
}
