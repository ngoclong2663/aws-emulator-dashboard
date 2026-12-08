//! The ports on the AWS SDK pointed at the emulator.

use std::collections::HashMap;

use async_trait::async_trait;
use aws_sdk_backup::types::{
    BackupPlanInput, BackupRuleInput, BackupSelection, Condition, ConditionType, Lifecycle,
};
use cloudtrail::adapters::{millis, unbuilt};
use shared::aws::{AwsClients, Clients, aws_failure};

use crate::{
    domain::{
        JobRecord, PlanInput, PlanListRecord, PlanRecord, PointRecord, RuleRecord, SelectionInput,
        SelectionListRecord, SelectionRecord, VaultRecord,
    },
    ports::out::{BackupStore, Page, R, ResourceReader, RoleReader},
};

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

async fn clients(aws: &AwsClients) -> R<Clients> {
    Ok(aws.get().await?)
}

/// [`BackupStore`] on AWS Backup.
pub struct AwsBackupStore {
    aws: AwsClients,
}

impl AwsBackupStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn plan_input(input: &PlanInput) -> R<BackupPlanInput> {
    let lifecycle = input.lifecycle.map(|(cold, delete)| {
        Lifecycle::builder()
            .set_move_to_cold_storage_after_days(cold)
            .set_delete_after_days(delete)
            .build()
    });
    let rule = BackupRuleInput::builder()
        .rule_name(&input.rule_name)
        .target_backup_vault_name(&input.vault)
        .set_schedule_expression(input.schedule.clone())
        .start_window_minutes(input.start_window)
        .completion_window_minutes(input.completion_window)
        .set_lifecycle(lifecycle)
        .build()
        .map_err(unbuilt)?;
    Ok(BackupPlanInput::builder()
        .backup_plan_name(&input.name)
        .rules(rule)
        .build()
        .map_err(unbuilt)?)
}

#[async_trait]
impl BackupStore for AwsBackupStore {
    async fn vaults(&self, token: Option<String>) -> R<Page<VaultRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .list_backup_vaults()
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .backup_vault_list()
            .iter()
            .map(|v| VaultRecord {
                name: owned(v.backup_vault_name()),
                arn: owned(v.backup_vault_arn()),
                created_ms: v.creation_date().map(millis),
                recovery_points: v.number_of_recovery_points(),
                encryption_key: owned(v.encryption_key_arn()),
                locked: v.locked(),
                min_days: v.min_retention_days(),
                max_days: v.max_retention_days(),
                lock_date_ms: v.lock_date().map(millis),
            })
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn vault(&self, name: &str) -> R<VaultRecord> {
        let c = clients(&self.aws).await?;
        let v = c
            .backup
            .describe_backup_vault()
            .backup_vault_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(VaultRecord {
            name: owned(v.backup_vault_name()),
            arn: owned(v.backup_vault_arn()),
            created_ms: v.creation_date().map(millis),
            recovery_points: v.number_of_recovery_points(),
            encryption_key: owned(v.encryption_key_arn()),
            locked: v.locked(),
            min_days: v.min_retention_days(),
            max_days: v.max_retention_days(),
            lock_date_ms: v.lock_date().map(millis),
        })
    }

    async fn points(&self, vault: &str, token: Option<String>) -> R<Page<PointRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .list_recovery_points_by_backup_vault()
            .backup_vault_name(vault)
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .recovery_points()
            .iter()
            .map(|p| PointRecord {
                arn: owned(p.recovery_point_arn()),
                vault: owned(p.backup_vault_name()),
                resource_arn: owned(p.resource_arn()),
                resource_type: owned(p.resource_type()),
                resource_name: owned(p.resource_name()),
                status: p.status().map(|s| s.as_str().to_owned()),
                created_ms: p.creation_date().map(millis),
                completed_ms: p.completion_date().map(millis),
                bytes: p.backup_size_in_bytes(),
                cold_days: p
                    .lifecycle()
                    .and_then(|l| l.move_to_cold_storage_after_days()),
                delete_days: p.lifecycle().and_then(|l| l.delete_after_days()),
            })
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn vault_policy(&self, name: &str) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .get_backup_vault_access_policy()
            .backup_vault_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.policy()))
    }

    async fn create_vault(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .create_backup_vault()
            .backup_vault_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_vault(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .delete_backup_vault()
            .backup_vault_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_lock(
        &self,
        name: &str,
        min_days: i64,
        max_days: Option<i64>,
        changeable_days: Option<i64>,
    ) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .put_backup_vault_lock_configuration()
            .backup_vault_name(name)
            .min_retention_days(min_days)
            .set_max_retention_days(max_days)
            .set_changeable_for_days(changeable_days)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_lock(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .delete_backup_vault_lock_configuration()
            .backup_vault_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_point(&self, vault: &str, arn: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .delete_recovery_point()
            .backup_vault_name(vault)
            .recovery_point_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn plans(&self, token: Option<String>) -> R<Page<PlanListRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .list_backup_plans()
            .set_next_token(token)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .backup_plans_list()
            .iter()
            .map(|p| PlanListRecord {
                id: owned(p.backup_plan_id()),
                arn: owned(p.backup_plan_arn()),
                name: owned(p.backup_plan_name()),
                version: owned(p.version_id()),
                created_ms: p.creation_date().map(millis),
                last_run_ms: p.last_execution_date().map(millis),
            })
            .collect();
        Ok((found, owned(out.next_token())))
    }

    async fn plan(&self, id: &str) -> R<PlanRecord> {
        let c = clients(&self.aws).await?;
        let p = c
            .backup
            .get_backup_plan()
            .backup_plan_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let plan = p.backup_plan();
        Ok(PlanRecord {
            arn: owned(p.backup_plan_arn()),
            name: plan.map(|b| b.backup_plan_name().to_owned()),
            version: owned(p.version_id()),
            created_ms: p.creation_date().map(millis),
            last_run_ms: p.last_execution_date().map(millis),
            rules: plan
                .map(|b| {
                    b.rules()
                        .iter()
                        .map(|r| RuleRecord {
                            name: r.rule_name().to_owned(),
                            vault: r.target_backup_vault_name().to_owned(),
                            schedule: owned(r.schedule_expression()),
                            start_window: r.start_window_minutes(),
                            completion_window: r.completion_window_minutes(),
                            cold_days: r
                                .lifecycle()
                                .and_then(|l| l.move_to_cold_storage_after_days()),
                            delete_days: r.lifecycle().and_then(|l| l.delete_after_days()),
                        })
                        .collect()
                })
                .unwrap_or_default(),
        })
    }

    async fn selections(&self, plan_id: &str) -> R<Vec<SelectionListRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .list_backup_selections()
            .backup_plan_id(plan_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .backup_selections_list()
            .iter()
            .map(|s| SelectionListRecord {
                id: owned(s.selection_id()),
                name: owned(s.selection_name()),
                role_arn: owned(s.iam_role_arn()),
            })
            .collect())
    }

    async fn selection(&self, plan_id: &str, id: &str) -> R<Option<SelectionRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .get_backup_selection()
            .backup_plan_id(plan_id)
            .selection_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.backup_selection().map(|s| SelectionRecord {
            resources: s.resources().to_vec(),
            tags: s
                .list_of_tags()
                .iter()
                .map(|t| (t.condition_key().to_owned(), t.condition_value().to_owned()))
                .collect(),
        }))
    }

    async fn create_plan(&self, input: &PlanInput) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .create_backup_plan()
            .backup_plan(plan_input(input)?)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.backup_plan_id()))
    }

    async fn update_plan(&self, id: &str, input: &PlanInput) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .update_backup_plan()
            .backup_plan_id(id)
            .backup_plan(plan_input(input)?)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_plan(&self, id: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .delete_backup_plan()
            .backup_plan_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_selection(&self, input: &SelectionInput) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let tags = match &input.tag {
            Some((key, value)) => Some(vec![
                Condition::builder()
                    .condition_type(ConditionType::Stringequals)
                    .condition_key(key)
                    .condition_value(value)
                    .build()
                    .map_err(unbuilt)?,
            ]),
            None => None,
        };
        let selection = BackupSelection::builder()
            .selection_name(&input.name)
            .iam_role_arn(&input.role_arn)
            .set_resources(input.resources.clone())
            .set_list_of_tags(tags)
            .build()
            .map_err(unbuilt)?;
        let out = c
            .backup
            .create_backup_selection()
            .backup_plan_id(&input.plan_id)
            .backup_selection(selection)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.selection_id()))
    }

    async fn delete_selection(&self, plan_id: &str, id: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.backup
            .delete_backup_selection()
            .backup_plan_id(plan_id)
            .selection_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn jobs(&self, kind: &str, token: Option<String>) -> R<Page<JobRecord>> {
        let c = clients(&self.aws).await?;
        match kind {
            "backup" => {
                let out = c
                    .backup
                    .list_backup_jobs()
                    .set_next_token(token)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                let found = out
                    .backup_jobs()
                    .iter()
                    .map(|j| JobRecord {
                        id: owned(j.backup_job_id()),
                        state: j.state().map(|s| s.as_str().to_owned()),
                        message: owned(j.status_message()),
                        resource_arn: owned(j.resource_arn()),
                        resource_type: owned(j.resource_type()),
                        resource_name: owned(j.resource_name()),
                        vault_name: owned(j.backup_vault_name()),
                        vault_arn: owned(j.backup_vault_arn()),
                        recovery_point_arn: owned(j.recovery_point_arn()),
                        role_arn: owned(j.iam_role_arn()),
                        created_ms: j.creation_date().map(millis),
                        completed_ms: j.completion_date().map(millis),
                        bytes: j.backup_size_in_bytes(),
                        ..JobRecord::default()
                    })
                    .collect();
                Ok((found, owned(out.next_token())))
            }
            "restore" => {
                let out = c
                    .backup
                    .list_restore_jobs()
                    .set_next_token(token)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                let found = out
                    .restore_jobs()
                    .iter()
                    .map(|j| JobRecord {
                        id: owned(j.restore_job_id()),
                        state: j.status().map(|s| s.as_str().to_owned()),
                        message: owned(j.status_message()),
                        resource_arn: owned(j.source_resource_arn()),
                        resource_type: owned(j.resource_type()),
                        vault_arn: owned(j.backup_vault_arn()),
                        recovery_point_arn: owned(j.recovery_point_arn()),
                        role_arn: owned(j.iam_role_arn()),
                        created_ms: j.creation_date().map(millis),
                        completed_ms: j.completion_date().map(millis),
                        bytes: j.backup_size_in_bytes(),
                        created_resource_arn: owned(j.created_resource_arn()),
                        ..JobRecord::default()
                    })
                    .collect();
                Ok((found, owned(out.next_token())))
            }
            _ => {
                let out = c
                    .backup
                    .list_copy_jobs()
                    .set_next_token(token)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                let found = out.copy_jobs().iter().map(copy_of).collect();
                Ok((found, owned(out.next_token())))
            }
        }
    }

    async fn job(&self, kind: &str, id: &str) -> R<JobRecord> {
        let c = clients(&self.aws).await?;
        match kind {
            "backup" => {
                let j = c
                    .backup
                    .describe_backup_job()
                    .backup_job_id(id)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok(JobRecord {
                    id: owned(j.backup_job_id()),
                    state: j.state().map(|s| s.as_str().to_owned()),
                    message: owned(j.status_message()),
                    resource_arn: owned(j.resource_arn()),
                    resource_type: owned(j.resource_type()),
                    resource_name: owned(j.resource_name()),
                    vault_name: owned(j.backup_vault_name()),
                    vault_arn: owned(j.backup_vault_arn()),
                    recovery_point_arn: owned(j.recovery_point_arn()),
                    role_arn: owned(j.iam_role_arn()),
                    created_ms: j.creation_date().map(millis),
                    completed_ms: j.completion_date().map(millis),
                    bytes: j.backup_size_in_bytes(),
                    ..JobRecord::default()
                })
            }
            "restore" => {
                let j = c
                    .backup
                    .describe_restore_job()
                    .restore_job_id(id)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok(JobRecord {
                    id: owned(j.restore_job_id()),
                    state: j.status().map(|s| s.as_str().to_owned()),
                    message: owned(j.status_message()),
                    resource_arn: owned(j.source_resource_arn()),
                    resource_type: owned(j.resource_type()),
                    vault_arn: owned(j.backup_vault_arn()),
                    recovery_point_arn: owned(j.recovery_point_arn()),
                    role_arn: owned(j.iam_role_arn()),
                    created_ms: j.creation_date().map(millis),
                    completed_ms: j.completion_date().map(millis),
                    bytes: j.backup_size_in_bytes(),
                    created_resource_arn: owned(j.created_resource_arn()),
                    ..JobRecord::default()
                })
            }
            _ => {
                let out = c
                    .backup
                    .describe_copy_job()
                    .copy_job_id(id)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok(out.copy_job().map(copy_of).unwrap_or_default())
            }
        }
    }

    async fn start_backup(
        &self,
        vault: &str,
        resource_arn: &str,
        role_arn: &str,
    ) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .start_backup_job()
            .backup_vault_name(vault)
            .resource_arn(resource_arn)
            .iam_role_arn(role_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.backup_job_id()))
    }

    async fn restore_metadata(
        &self,
        vault: &str,
        point_arn: &str,
    ) -> R<(Option<String>, Vec<(String, String)>)> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .get_recovery_point_restore_metadata()
            .backup_vault_name(vault)
            .recovery_point_arn(point_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        let metadata = out
            .restore_metadata()
            .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default();
        Ok((owned(out.resource_type()), metadata))
    }

    async fn start_restore(
        &self,
        point_arn: &str,
        role_arn: &str,
        resource_type: Option<&str>,
        metadata: Vec<(String, String)>,
    ) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .start_restore_job()
            .recovery_point_arn(point_arn)
            .iam_role_arn(role_arn)
            .set_resource_type(owned(resource_type))
            .set_metadata(Some(metadata.into_iter().collect::<HashMap<_, _>>()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.restore_job_id()))
    }

    async fn start_copy(
        &self,
        point_arn: &str,
        source_vault: &str,
        target_vault_arn: &str,
        role_arn: &str,
    ) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .backup
            .start_copy_job()
            .recovery_point_arn(point_arn)
            .source_backup_vault_name(source_vault)
            .destination_backup_vault_arn(target_vault_arn)
            .iam_role_arn(role_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.copy_job_id()))
    }
}

fn copy_of(j: &aws_sdk_backup::types::CopyJob) -> JobRecord {
    JobRecord {
        id: owned(j.copy_job_id()),
        state: j.state().map(|s| s.as_str().to_owned()),
        message: owned(j.status_message()),
        resource_arn: owned(j.resource_arn()),
        resource_type: owned(j.resource_type()),
        resource_name: owned(j.resource_name()),
        vault_arn: owned(j.source_backup_vault_arn()),
        target_vault_arn: owned(j.destination_backup_vault_arn()),
        recovery_point_arn: owned(
            j.destination_recovery_point_arn()
                .or(j.source_recovery_point_arn()),
        ),
        role_arn: owned(j.iam_role_arn()),
        created_ms: j.creation_date().map(millis),
        completed_ms: j.completion_date().map(millis),
        bytes: j.backup_size_in_bytes(),
        ..JobRecord::default()
    }
}

/// [`RoleReader`] on IAM.
pub struct AwsRoleReader {
    aws: AwsClients,
}

impl AwsRoleReader {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl RoleReader for AwsRoleReader {
    async fn trust(&self, name: &str) -> Option<String> {
        let c = self.aws.get().await.ok()?;
        let out = c.iam.get_role().role_name(name).send().await.ok()?;
        let role = out.role()?;
        Some(
            role.assume_role_policy_document()
                .unwrap_or_default()
                .to_owned(),
        )
    }

    async fn attached(&self, name: &str) -> Vec<String> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c
            .iam
            .list_attached_role_policies()
            .role_name(name)
            .send()
            .await
        else {
            return vec![];
        };
        out.attached_policies()
            .iter()
            .map(|p| p.policy_name().unwrap_or_default().to_owned())
            .collect()
    }
}

/// [`ResourceReader`] on DynamoDB, S3, EC2 and EFS.
pub struct AwsResourceReader {
    aws: AwsClients,
}

impl AwsResourceReader {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl ResourceReader for AwsResourceReader {
    async fn table_names(&self) -> Option<Vec<String>> {
        let c = self.aws.get().await.ok()?;
        let mut names = Vec::new();
        let mut start: Option<String> = None;
        loop {
            let page = c
                .dynamodb
                .list_tables()
                .set_exclusive_start_table_name(start)
                .send()
                .await
                .ok()?;
            names.extend(page.table_names().iter().cloned());
            start = owned(page.last_evaluated_table_name());
            if start.is_none() {
                return Some(names);
            }
        }
    }

    async fn table_arn(&self, name: &str) -> Option<String> {
        let c = self.aws.get().await.ok()?;
        let out = c
            .dynamodb
            .describe_table()
            .table_name(name)
            .send()
            .await
            .ok()?;
        owned(out.table()?.table_arn()).filter(|a| !a.is_empty())
    }

    async fn table_tags(&self, arn: &str) -> Vec<(String, String)> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c
            .dynamodb
            .list_tags_of_resource()
            .resource_arn(arn)
            .send()
            .await
        else {
            return vec![];
        };
        out.tags()
            .iter()
            .map(|t| (t.key().to_owned(), t.value().to_owned()))
            .collect()
    }

    async fn bucket_names(&self) -> Vec<String> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c.s3.list_buckets().send().await else {
            return vec![];
        };
        out.buckets()
            .iter()
            .map(|b| b.name().unwrap_or_default().to_owned())
            .collect()
    }

    async fn bucket_tags(&self, bucket: &str) -> Vec<(String, String)> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c.s3.get_bucket_tagging().bucket(bucket).send().await else {
            return vec![];
        };
        out.tag_set()
            .iter()
            .map(|t| (t.key().to_owned(), t.value().to_owned()))
            .collect()
    }

    async fn volumes(&self) -> Vec<(Option<String>, Vec<(String, String)>)> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c.ec2.describe_volumes().send().await else {
            return vec![];
        };
        out.volumes()
            .iter()
            .map(|v| {
                let tags = v
                    .tags()
                    .iter()
                    .map(|t| {
                        (
                            t.key().unwrap_or_default().to_owned(),
                            t.value().unwrap_or_default().to_owned(),
                        )
                    })
                    .collect();
                (owned(v.volume_id()), tags)
            })
            .collect()
    }

    async fn file_systems(
        &self,
    ) -> Vec<(
        Option<String>,
        Option<String>,
        Option<String>,
        Vec<(String, String)>,
    )> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c.efs.describe_file_systems().send().await else {
            return vec![];
        };
        out.file_systems()
            .iter()
            .map(|f| {
                let tags = f
                    .tags()
                    .iter()
                    .map(|t| (t.key().to_owned(), t.value().to_owned()))
                    .collect();
                (
                    owned(f.file_system_arn()),
                    owned(f.name()),
                    Some(f.file_system_id().to_owned()),
                    tags,
                )
            })
            .collect()
    }
}
