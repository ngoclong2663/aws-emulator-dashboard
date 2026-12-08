use super::{R, StepFunctionsUseCases};
use crate::{
    domain::{MachineSummary, collate::locale_cmp},
    error::states,
};

impl StepFunctionsUseCases {
    /// Every state machine, by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_machines(&self) -> R<Vec<MachineSummary>> {
        let mut out = self.store.machines().await.map_err(states)?;
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }
}
