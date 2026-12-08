//! `web/src/server/athena/queries.ts`: starting, stopping and listing queries, and one query
//! explained.

use std::time::Duration;

use glue::domain::{TableRecord, rules::format_of};
use stepfunctions::domain::collate::locale_cmp;

use super::{AthenaUseCases, R};
use crate::{
    domain::{
        Query, QueryBody, QueryInput, QueryPage, QueryRecord, QuerySummary, ReadTable, ResultPage,
        Started, check,
        explain::{
            DONE, Explained, PAGE_ROWS, cancelled, cost_of, missing_column, missing_column_text,
            missing_table, missing_table_text, other_failure, page_of, success_checks, summary_of,
        },
        sql::{filters_on, tables_read},
    },
    error::{athena, athena_starting},
};

/// Compressed by its location's extension (`/\.(gz|bz2|zst|snappy)$/i`).
fn compressed_location(location: &str) -> bool {
    let lower = location.to_lowercase();
    [".gz", ".bz2", ".zst", ".snappy"]
        .iter()
        .any(|ext| lower.ends_with(ext))
}

impl AthenaUseCases {
    /// `startQuery`: starts a query and waits up to 20 seconds for it to end.
    #[tracing::instrument(skip(self))]
    pub async fn start_query(&self, b: &QueryBody) -> R<Started> {
        let input = QueryInput {
            sql: b.sql.clone(),
            workgroup: b.workgroup.clone(),
            database: (!b.database.is_empty()).then(|| b.database.clone()),
            output_location: (!b.output_location.is_empty()).then(|| b.output_location.clone()),
        };
        let id = self
            .athena
            .start(&input)
            .await
            .map_err(athena_starting)?
            .unwrap_or_default();
        let mut state = "QUEUED".to_owned();
        for _ in 0..80 {
            let q = self.athena.query(&id).await.map_err(athena)?;
            state = q
                .and_then(|q| q.state)
                .unwrap_or_else(|| "QUEUED".to_owned());
            if DONE.contains(&state.as_str()) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        Ok(Started { id, state })
    }

    #[tracing::instrument(skip(self))]
    pub async fn stop_query(&self, id: &str) -> R<()> {
        self.athena.stop(id).await.map_err(athena)
    }

    /// `listQueries`: a page of 50, newest first.
    #[tracing::instrument(skip(self))]
    pub async fn list_queries(&self, workgroup: &str, next: &str) -> R<QueryPage> {
        let (ids, token) = self
            .athena
            .query_ids(
                (!workgroup.is_empty()).then_some(workgroup),
                50,
                (!next.is_empty()).then(|| next.to_owned()),
            )
            .await
            .map_err(athena)?;
        let found = if ids.is_empty() {
            vec![]
        } else {
            self.athena.queries(&ids).await.map_err(athena)?
        };
        let mut queries: Vec<QuerySummary> = found.iter().map(summary_of).collect();
        queries.sort_by(|a, b| {
            locale_cmp(
                b.submitted.as_deref().unwrap_or_default(),
                a.submitted.as_deref().unwrap_or_default(),
            )
        });
        Ok(QueryPage {
            queries,
            next: token,
        })
    }

    /// `resultsOf`: a page of results, or None when Athena refuses them.
    async fn results_of(&self, id: &str, next: &str) -> Option<ResultPage> {
        let first = next.is_empty();
        let max = if first { PAGE_ROWS + 1 } else { PAGE_ROWS };
        let token = (!first).then(|| next.to_owned());
        let r = self.athena.results(id, max, token).await.ok()?;
        Some(page_of(r, first))
    }

    /// A catalog table, or None for anything Glue refuses (a CTE or a subquery alias).
    async fn catalog_table(&self, database: &str, name: &str) -> Option<TableRecord> {
        self.glue
            .catalog_store()
            .table(database, name)
            .await
            .ok()
            .flatten()
    }

    /// `readTables`: how each table the query read affects what it scanned.
    async fn read_tables(&self, q: &QuerySummary) -> Vec<ReadTable> {
        if q.statement_type.as_deref() != Some("DML") {
            return vec![];
        }
        let refs = tables_read(&q.sql, q.database.as_deref().unwrap_or_default());
        let mut out = Vec::new();
        for (database, name) in refs.into_iter().take(8) {
            let Some(t) = self.catalog_table(&database, &name).await else {
                continue;
            };
            let format = format_of(&t);
            let keys: Vec<String> = t.partition_keys.iter().map(|k| k.name.clone()).collect();
            let compressed = format == "Parquet"
                || format == "ORC"
                || t.compressed
                || compressed_location(t.location.as_deref().unwrap_or_default());
            let filtered = !keys.is_empty() && filters_on(&q.sql, &keys);
            out.push(ReadTable {
                database,
                name,
                format: format.to_owned(),
                compressed,
                partition_keys: keys,
                filtered,
            });
        }
        out
    }

    /// `failureOf`: why a query failed, in the console's words, with what exists instead.
    async fn failure_of(&self, q: &QuerySummary) -> R<Explained> {
        let reason = q
            .reason
            .clone()
            .unwrap_or_else(|| "The query failed.".to_owned());
        let mut checks = vec![check("Error", "fail", reason.clone())];
        if let Some((db, table)) = missing_table(&reason) {
            let catalog = self.glue.get_catalog().await?;
            let listed: Vec<(String, Vec<String>)> = catalog
                .databases
                .iter()
                .map(|d| {
                    (
                        d.name.clone(),
                        d.tables.iter().map(|t| t.name.clone()).collect(),
                    )
                })
                .collect();
            let text = missing_table_text(&db, &table, &listed);
            checks.push(check("Table", "fail", text.clone()));
            return Ok((text, checks));
        }
        if let Some(column) = missing_column(&reason) {
            let mut lists = Vec::new();
            for (database, name) in tables_read(&q.sql, q.database.as_deref().unwrap_or_default())
                .into_iter()
                .take(5)
            {
                let Ok(found) = self.glue.catalog_store().table(&database, &name).await else {
                    continue;
                };
                let cols: Vec<&str> = found
                    .as_ref()
                    .map(|t| {
                        t.columns
                            .iter()
                            .chain(&t.partition_keys)
                            .map(|c| c.name.as_str())
                            .collect()
                    })
                    .unwrap_or_default();
                lists.push(format!("{name} ({})", cols.join(", ")));
            }
            let text = missing_column_text(&column, &lists);
            checks.push(check("Column", "fail", text.clone()));
            return Ok((text, checks));
        }
        Ok(other_failure(&reason, &q.sql, checks))
    }

    /// `getQuery`: the query, its cost, results, and verdict.
    #[tracing::instrument(skip(self))]
    pub async fn get_query(&self, id: &str, next: &str) -> R<Query> {
        let q = self
            .athena
            .query(id)
            .await
            .map_err(athena)?
            .unwrap_or_else(QueryRecord::default);
        let summary = summary_of(&q);
        let priced = cost_of(
            summary.bytes,
            summary.statement_type.as_deref(),
            &summary.state,
        );
        let succeeded = summary.state == "SUCCEEDED";
        let results = if succeeded {
            self.results_of(id, next).await
        } else {
            None
        };
        let tables = if succeeded {
            self.read_tables(&summary).await
        } else {
            vec![]
        };
        let (verdict, checks) = match summary.state.as_str() {
            "SUCCEEDED" => success_checks(&summary, &priced, &tables, results.as_ref()),
            "FAILED" => self.failure_of(&summary).await?,
            "CANCELLED" => cancelled(&summary),
            _ => ("Running: choose Refresh in a moment.".to_owned(), vec![]),
        };
        Ok(Query {
            summary,
            output_location: q.output_location,
            error_category: q.error_category,
            error_type: q.error_type,
            cost: priced.cost,
            tables,
            verdict,
            checks,
            results,
        })
    }
}
