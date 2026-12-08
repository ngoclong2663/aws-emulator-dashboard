use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    /// Suspend or resume these processes.
    #[tracing::instrument(skip(self))]
    pub async fn set_processes(
        &self,
        name: &str,
        processes: &[String],
        suspend: bool,
    ) -> Result<(), AutoScalingError> {
        self.store.set_processes(name, processes, suspend).await
    }
}
