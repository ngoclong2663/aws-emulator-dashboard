use super::IamUseCases;
use crate::{
    domain::{SimulationResult, rules::validate_simulation},
    error::IamError,
};

impl IamUseCases {
    /// What the policies say. The emulator doesn't enforce every operation, but the simulator
    /// evaluates them all.
    #[tracing::instrument(skip(self))]
    pub async fn simulate(
        &self,
        principal_arn: &str,
        actions: &[String],
        resources: &[String],
    ) -> Result<Vec<SimulationResult>, IamError> {
        validate_simulation(principal_arn, actions, resources).map_err(|(field, message)| {
            IamError::InvalidField {
                field,
                message: message.into(),
            }
        })?;
        self.store.simulate(principal_arn, actions, resources).await
    }
}
