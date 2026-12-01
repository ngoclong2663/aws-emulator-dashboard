use super::{RdsUseCases, check_id};
use crate::{domain::Action, error::RdsError};

impl RdsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn run_action(&self, id: &str, action: Action) -> Result<(), RdsError> {
        check_id(id)?;
        let db = self.store.instance(id).await?;
        let refuse = |message| Err(RdsError::InvalidState(message));
        match (action, db.instance.status.as_str()) {
            (Action::Start, "stopped") | (Action::Stop | Action::Reboot, "available") => {}
            (Action::Start, _) => return refuse("Only a stopped database can be started"),
            (Action::Stop, _) => return refuse("Only an available database can be stopped"),
            (Action::Reboot, _) => return refuse("Only an available database can be rebooted"),
        }
        if action == Action::Stop {
            if db.instance.cluster_id.is_some() {
                return refuse("A cluster's instances are stopped with their cluster");
            }
            // The emulator stops both.
            if db.replica_of.is_some() || !db.replicas.is_empty() {
                return refuse("A replica, or a database that has one, can't be stopped");
            }
        }
        self.store.run_action(id, action).await
    }
}
