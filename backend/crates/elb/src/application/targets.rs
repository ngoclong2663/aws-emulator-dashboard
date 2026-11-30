use super::{ElbUseCases, check_target_group};
use crate::{
    domain::{NewTarget, checks},
    error::ElbError,
};

impl ElbUseCases {
    /// All or nothing: one wrong target fails the whole call.
    #[tracing::instrument(skip(self))]
    pub async fn register_targets(&self, arn: &str, targets: &[NewTarget]) -> Result<(), ElbError> {
        check_target_group(arn)?;
        checks::targets(targets)?;
        match self.store.target_group(arn).await?.target_type.as_str() {
            "instance" => self.check_instances(targets).await?,
            "ip" => {}
            _ => {
                return Err(ElbError::field(
                    "targets",
                    "Only instances and IP addresses can be registered here",
                ));
            }
        }
        self.store.register(arn, targets).await
    }

    /// AWS only takes running instances; the emulator takes any (measured).
    async fn check_instances(&self, targets: &[NewTarget]) -> Result<(), ElbError> {
        let mut ids: Vec<String> = Vec::new();
        for t in targets {
            if !ids.contains(&t.id) {
                ids.push(t.id.clone());
            }
        }
        let found = self.store.instance_states(&ids).await?;
        for id in &ids {
            let state = found.iter().find(|(i, _)| i == id).map(|(_, s)| s.as_str());
            let problem = match state {
                Some("running") => continue,
                Some(state) => {
                    format!("Instance {id} is {state}: only running instances can be registered")
                }
                None => format!("Instance {id} does not exist"),
            };
            return Err(ElbError::field("targets", problem));
        }
        Ok(())
    }

    /// As on AWS, deregistering a target that isn't there succeeds.
    #[tracing::instrument(skip(self))]
    pub async fn deregister_targets(
        &self,
        arn: &str,
        targets: &[NewTarget],
    ) -> Result<(), ElbError> {
        check_target_group(arn)?;
        checks::targets(targets)?;
        self.store.target_group(arn).await?;
        self.store.deregister(arn, targets).await
    }
}
