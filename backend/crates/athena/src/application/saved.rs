//! `web/src/server/athena/saved.ts`: saved (named) queries of every workgroup.

use stepfunctions::domain::collate::locale_cmp;

use super::{AthenaUseCases, R};
use crate::{
    domain::{SavedBody, SavedQuery},
    error::athena,
};

impl AthenaUseCases {
    /// `listSaved`: by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_saved(&self) -> R<Vec<SavedQuery>> {
        // One page of workgroups, as the console reads them here.
        let (groups, _) = self.athena.workgroup_names(None).await.map_err(athena)?;
        let mut out = Vec::new();
        for workgroup in groups {
            let mut ids = Vec::new();
            let mut token = None;
            loop {
                let (page, next) = self
                    .athena
                    .named_query_ids(&workgroup, token)
                    .await
                    .map_err(athena)?;
                ids.extend(page);
                token = next;
                if token.is_none() {
                    break;
                }
            }
            for chunk in ids.chunks(50) {
                let found = self.athena.named_queries(chunk).await.map_err(athena)?;
                out.extend(found.into_iter().map(|q| SavedQuery {
                    id: q.id.unwrap_or_default(),
                    name: q.name,
                    description: q.description.filter(|d| !d.is_empty()),
                    database: q.database,
                    sql: q.sql,
                    workgroup: q.workgroup.unwrap_or_else(|| workgroup.clone()),
                }));
            }
        }
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// `putSaved`: its ID.
    #[tracing::instrument(skip(self))]
    pub async fn put_saved(&self, b: &SavedBody) -> R<String> {
        let description = (!b.description.is_empty()).then_some(b.description.as_str());
        Ok(self
            .athena
            .create_named_query(&b.name, description, &b.database, &b.sql, &b.workgroup)
            .await
            .map_err(athena)?
            .unwrap_or_default())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_saved(&self, id: &str) -> R<()> {
        self.athena.delete_named_query(id).await.map_err(athena)
    }
}
