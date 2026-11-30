use super::{VpcUseCases, check_id};
use crate::{
    domain::rules::{self, TableChange},
    error::VpcError,
};

impl VpcUseCases {
    /// `None` goes back to the main route table.
    #[tracing::instrument(skip(self))]
    pub async fn set_route_table(&self, subnet: &str, table: Option<&str>) -> Result<(), VpcError> {
        check_id("id", "subnet", subnet)?;
        if table.is_some_and(|t| !rules::is_id("rtb", t)) {
            return Err(VpcError::field("routeTableId", "Choose a route table"));
        }
        let current = self.store.association(subnet).await?;
        match rules::table_change(current.as_ref(), table) {
            TableChange::None => Ok(()),
            TableChange::Associate(table) => self.store.associate(&table, subnet).await,
            TableChange::Replace { association, table } => {
                self.store.replace_association(&association, &table).await
            }
            TableChange::Disassociate(association) => self.store.disassociate(&association).await,
        }
    }
}
