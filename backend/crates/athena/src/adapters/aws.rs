//! The ports on the AWS SDK pointed at the emulator.

use async_trait::async_trait;
use aws_sdk_athena::types::{
    QueryExecution, QueryExecutionContext, ResultConfiguration, ResultConfigurationUpdates,
    WorkGroupConfiguration, WorkGroupConfigurationUpdates,
};
use cloudtrail::adapters::millis;
use shared::aws::{AwsClients, Clients, aws_failure};

use crate::{
    domain::{
        NamedQueryRecord, QueryInput, QueryRecord, ResultRecord, WorkgroupInput, WorkgroupRecord,
    },
    ports::out::{Page, QueryStore, R},
};

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

async fn clients(aws: &AwsClients) -> R<Clients> {
    Ok(aws.get().await?)
}

fn query_of(q: &QueryExecution) -> QueryRecord {
    let status = q.status();
    let error = status.and_then(|s| s.athena_error());
    QueryRecord {
        id: owned(q.query_execution_id()),
        sql: owned(q.query()),
        state: status
            .and_then(|s| s.state())
            .map(|s| s.as_str().to_owned()),
        reason: owned(status.and_then(|s| s.state_change_reason())),
        database: owned(q.query_execution_context().and_then(|c| c.database())),
        workgroup: owned(q.work_group()),
        submitted_ms: status.and_then(|s| s.submission_date_time()).map(millis),
        completed_ms: status.and_then(|s| s.completion_date_time()).map(millis),
        bytes: q.statistics().and_then(|s| s.data_scanned_in_bytes()),
        statement_type: q.statement_type().map(|t| t.as_str().to_owned()),
        sub_type: owned(q.substatement_type()),
        output_location: owned(q.result_configuration().and_then(|r| r.output_location())),
        error_category: error.and_then(|e| e.error_category()),
        error_type: error.and_then(|e| e.error_type()),
    }
}

/// [`QueryStore`] on Athena.
pub struct AwsQueryStore {
    aws: AwsClients,
}

impl AwsQueryStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl QueryStore for AwsQueryStore {
    async fn start(&self, input: &QueryInput) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let context = input
            .database
            .as_ref()
            .map(|d| QueryExecutionContext::builder().database(d).build());
        let results = input
            .output_location
            .as_ref()
            .map(|o| ResultConfiguration::builder().output_location(o).build());
        let out = c
            .athena
            .start_query_execution()
            .query_string(&input.sql)
            .work_group(&input.workgroup)
            .set_query_execution_context(context)
            .set_result_configuration(results)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.query_execution_id()))
    }

    async fn query(&self, id: &str) -> R<Option<QueryRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .get_query_execution()
            .query_execution_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.query_execution().map(query_of))
    }

    async fn results(&self, id: &str, max: i32, token: Option<String>) -> R<ResultRecord> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .get_query_results()
            .query_execution_id(id)
            .max_results(max)
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let set = out.result_set();
        let columns = set
            .and_then(|s| s.result_set_metadata())
            .map(|m| {
                m.column_info()
                    .iter()
                    .map(|c| {
                        (
                            c.label().unwrap_or(c.name()).to_owned(),
                            c.r#type().to_owned(),
                        )
                    })
                    .collect()
            })
            .unwrap_or_default();
        let rows = set
            .map(|s| {
                s.rows()
                    .iter()
                    .map(|r| r.data().iter().map(|d| owned(d.var_char_value())).collect())
                    .collect()
            })
            .unwrap_or_default();
        Ok(ResultRecord {
            columns,
            rows,
            next: owned(out.next_token()),
        })
    }

    async fn stop(&self, id: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.athena
            .stop_query_execution()
            .query_execution_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn query_ids(
        &self,
        workgroup: Option<&str>,
        max: i32,
        token: Option<String>,
    ) -> R<Page<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .list_query_executions()
            .set_work_group(owned(workgroup))
            .max_results(max)
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((out.query_execution_ids().to_vec(), owned(out.next_token())))
    }

    async fn queries(&self, ids: &[String]) -> R<Vec<QueryRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .batch_get_query_execution()
            .set_query_execution_ids(Some(ids.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.query_executions().iter().map(query_of).collect())
    }

    async fn workgroup_names(&self, token: Option<String>) -> R<Page<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .list_work_groups()
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((
            out.work_groups()
                .iter()
                .map(|w| w.name().unwrap_or_default().to_owned())
                .collect(),
            owned(out.next_token()),
        ))
    }

    async fn workgroup(&self, name: &str) -> R<Option<WorkgroupRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .get_work_group()
            .work_group(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.work_group().map(|w| {
            let conf = w.configuration();
            let engine = conf.and_then(|c| c.engine_version());
            WorkgroupRecord {
                name: w.name().to_owned(),
                state: w.state().map(|s| s.as_str().to_owned()),
                description: owned(w.description()),
                output_location: owned(
                    conf.and_then(|c| c.result_configuration())
                        .and_then(|r| r.output_location()),
                ),
                enforce: conf.and_then(|c| c.enforce_work_group_configuration()),
                cutoff: conf.and_then(|c| c.bytes_scanned_cutoff_per_query()),
                engine: owned(
                    engine
                        .and_then(|e| e.effective_engine_version())
                        .or_else(|| engine.and_then(|e| e.selected_engine_version())),
                ),
                created_ms: w.creation_time().map(millis),
            }
        }))
    }

    async fn create_workgroup(&self, input: &WorkgroupInput) -> R<()> {
        let c = clients(&self.aws).await?;
        let results = input
            .output_location
            .as_ref()
            .map(|o| ResultConfiguration::builder().output_location(o).build());
        let conf = WorkGroupConfiguration::builder()
            .enforce_work_group_configuration(input.enforce)
            .set_result_configuration(results)
            .set_bytes_scanned_cutoff_per_query(input.cutoff)
            .build();
        c.athena
            .create_work_group()
            .name(&input.name)
            .set_description((!input.description.is_empty()).then(|| input.description.clone()))
            .configuration(conf)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn update_workgroup(&self, input: &WorkgroupInput) -> R<()> {
        let c = clients(&self.aws).await?;
        let results = match &input.output_location {
            Some(o) => ResultConfigurationUpdates::builder().output_location(o),
            None => ResultConfigurationUpdates::builder().remove_output_location(true),
        }
        .build();
        let mut updates = WorkGroupConfigurationUpdates::builder()
            .enforce_work_group_configuration(input.enforce)
            .result_configuration_updates(results);
        updates = match input.cutoff {
            Some(n) => updates.bytes_scanned_cutoff_per_query(n),
            None => updates.remove_bytes_scanned_cutoff_per_query(true),
        };
        c.athena
            .update_work_group()
            .work_group(&input.name)
            .description(&input.description)
            .configuration_updates(updates.build())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_workgroup(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.athena
            .delete_work_group()
            .work_group(name)
            .recursive_delete_option(true)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn named_query_ids(&self, workgroup: &str, token: Option<String>) -> R<Page<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .list_named_queries()
            .work_group(workgroup)
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((out.named_query_ids().to_vec(), owned(out.next_token())))
    }

    async fn named_queries(&self, ids: &[String]) -> R<Vec<NamedQueryRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .batch_get_named_query()
            .set_named_query_ids(Some(ids.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .named_queries()
            .iter()
            .map(|q| NamedQueryRecord {
                id: owned(q.named_query_id()),
                name: q.name().to_owned(),
                description: owned(q.description()),
                database: q.database().to_owned(),
                sql: q.query_string().to_owned(),
                workgroup: owned(q.work_group()),
            })
            .collect())
    }

    async fn create_named_query(
        &self,
        name: &str,
        description: Option<&str>,
        database: &str,
        sql: &str,
        workgroup: &str,
    ) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .athena
            .create_named_query()
            .name(name)
            .set_description(owned(description))
            .database(database)
            .query_string(sql)
            .work_group(workgroup)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.named_query_id()))
    }

    async fn delete_named_query(&self, id: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.athena
            .delete_named_query()
            .named_query_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}
