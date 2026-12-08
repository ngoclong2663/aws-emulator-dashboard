//! `web/src/server/glue/catalog.ts`: the catalog, one table explained, and databases and tables
//! created or deleted.

use futures::future::try_join_all;
use stepfunctions::domain::collate::locale_cmp;

use super::{GlueUseCases, R};
use crate::{
    domain::{
        Catalog, Database, DatabaseBody, ObjectRecord, PartitionRecord, Table, TableRecord,
        rules::{iso, split_s3, summary_of},
        table::{
            BUCKET_OBJECT_LIMIT, TableFacts, data_of, first_line_of, header_key, newest,
            sort_partitions, table_of,
        },
    },
    error::glue,
};

impl GlueUseCases {
    /// `tablesOf`: every table of a database.
    pub async fn tables_of(&self, database: &str) -> R<Vec<TableRecord>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.catalog.tables(database, token).await.map_err(glue)?;
            out.extend(page);
            token = next;
            if token.is_none() {
                return Ok(out);
            }
        }
    }

    /// `getCatalog`: every database with its tables, by name.
    #[tracing::instrument(skip(self))]
    pub async fn get_catalog(&self) -> R<Catalog> {
        let mut dbs = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.catalog.databases(token).await.map_err(glue)?;
            dbs.extend(page);
            token = next;
            if token.is_none() {
                break;
            }
        }
        let mut databases = try_join_all(dbs.into_iter().map(|d| async move {
            let mut tables: Vec<_> = self
                .tables_of(&d.name)
                .await?
                .iter()
                .map(|t| summary_of(&d.name, t))
                .collect();
            tables.sort_by(|a, b| locale_cmp(&a.name, &b.name));
            Ok::<_, crate::error::AuditError>(Database {
                name: d.name.clone(),
                description: d.description.filter(|s| !s.is_empty()),
                location: d.location.filter(|s| !s.is_empty()),
                created: iso(d.created_ms),
                tables,
            })
        }))
        .await?;
        databases.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(Catalog { databases })
    }

    /// `objectsUnder`: the objects under a prefix, page after page until `max`.
    pub async fn objects_under(
        &self,
        bucket: &str,
        prefix: &str,
        max: usize,
    ) -> R<Vec<ObjectRecord>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.files.objects(bucket, prefix, token).await?;
            out.extend(page);
            token = next;
            if token.is_none() || out.len() >= max {
                return Ok(out);
            }
        }
    }

    /// `getTable`: the table, its files and partitions, and what to fix.
    #[tracing::instrument(skip(self))]
    pub async fn get_table(&self, database: &str, name: &str) -> R<Table> {
        let t = self
            .catalog
            .table(database, name)
            .await
            .map_err(glue)?
            .unwrap_or_else(|| TableRecord {
                name: name.to_owned(),
                ..TableRecord::default()
            });
        let summary = summary_of(database, &t);
        let mut partitions: Vec<PartitionRecord> = Vec::new();
        if !summary.partition_keys.is_empty() {
            let mut token = None;
            loop {
                let (page, next) = self
                    .catalog
                    .partitions(database, name, token)
                    .await
                    .map_err(glue)?;
                partitions.extend(page);
                token = next;
                if token.is_none() {
                    break;
                }
            }
            sort_partitions(&mut partitions);
        }
        let location = summary.location.as_deref().and_then(split_s3);
        let all = match &location {
            Some((bucket, prefix)) => {
                self.objects_under(bucket, prefix, BUCKET_OBJECT_LIMIT)
                    .await?
            }
            None => vec![],
        };
        let data = data_of(all);
        let bucket_objects = match &location {
            Some((bucket, _)) => Some(
                self.objects_under(bucket, "", BUCKET_OBJECT_LIMIT)
                    .await?
                    .len(),
            ),
            None => None,
        };
        let first_line = if summary.format == "CSV" && !data.is_empty() {
            match split_s3(summary.location.as_deref().unwrap_or_default()) {
                Some((bucket, _)) => {
                    let key = header_key(&newest(&data), &data);
                    self.files
                        .head_text(&bucket, &key)
                        .await
                        .ok()
                        .map(|text| first_line_of(&text))
                }
                None => None,
            }
        } else {
            None
        };
        Ok(table_of(TableFacts {
            database,
            name,
            table: &t,
            partitions,
            location,
            data,
            bucket_objects,
            first_line,
        }))
    }

    /// `putDatabase`.
    #[tracing::instrument(skip(self))]
    pub async fn put_database(&self, b: &DatabaseBody) -> R<String> {
        let description = (!b.description.is_empty()).then_some(b.description.as_str());
        self.catalog
            .create_database(&b.name, description)
            .await
            .map_err(glue)?;
        Ok(b.name.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_database(&self, name: &str) -> R<()> {
        self.catalog.delete_database(name).await.map_err(glue)
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_table(&self, database: &str, name: &str) -> R<()> {
        self.catalog
            .delete_table(database, name)
            .await
            .map_err(glue)
    }
}
