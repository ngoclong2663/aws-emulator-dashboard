use async_trait::async_trait;
use aws_sdk_rds::{Client, primitives::DateTime, types as aws};
use shared::aws::{AwsClients, aws_failure, iso_from_millis, iso_from_nanos};

use crate::{
    domain::{
        Action, AppliedGroup, Changes, Cluster, ClusterInfo, Event, Instance, InstanceInfo, Kind,
        LogFile, Member, NewInstance, Pair, Parameter, ParameterGroup, Restore, SecurityGroup,
        Snapshot, Subnet, SubnetGroup,
    },
    error::RdsError,
    ports::out::DatabaseStore,
};

type R<T> = Result<T, RdsError>;

/// [`DatabaseStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsDatabaseStore {
    aws: AwsClients,
}

impl AwsDatabaseStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn rds(&self) -> R<Client> {
        Ok(self.aws.get().await?.rds)
    }

    async fn ec2(&self) -> R<aws_sdk_ec2::Client> {
        Ok(self.aws.get().await?.ec2)
    }
}

/// Every item of a paginated call.
macro_rules! all {
    ($request:expr) => {
        $request
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

/// Sends a request and maps its error.
macro_rules! send {
    ($request:expr) => {
        $request.send().await.map_err(aws_failure)?
    };
}

/// Sends a request and explains its error: see [`RdsError::explained`].
macro_rules! explain {
    ($request:expr) => {
        $request
            .send()
            .await
            .map_err(|e| RdsError::from(aws_failure(e)).explained())?
    };
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_nanos(d.as_nanos()))
}

fn pairs(tags: &[aws::Tag]) -> Vec<Pair> {
    tags.iter()
        .map(|t| Pair {
            key: owned(t.key()),
            value: owned(t.value()),
        })
        .collect()
}

fn group_ids(list: &[aws::VpcSecurityGroupMembership]) -> Vec<String> {
    list.iter()
        .map(|g| owned(g.vpc_security_group_id()))
        .collect()
}

/// Passwords are only ever masked by AWS, and not even that is passed on.
fn pending(p: Option<&aws::PendingModifiedValues>) -> Vec<Pair> {
    let Some(p) = p else {
        return vec![];
    };
    let number = |n: Option<i32>| n.map(|n| n.to_string());
    let on = |b: bool| if b { "On" } else { "Off" }.to_owned();
    let all = [
        ("Class", text(p.db_instance_class())),
        ("Storage (GiB)", number(p.allocated_storage())),
        ("Storage type", text(p.storage_type())),
        ("Provisioned IOPS", number(p.iops())),
        ("Engine version", text(p.engine_version())),
        ("Multi-AZ", p.multi_az().map(on)),
        ("Backups (days)", number(p.backup_retention_period())),
        ("Identifier", text(p.db_instance_identifier())),
        ("Port", number(p.port())),
        (
            "Master password",
            p.master_user_password().map(|_| "Changes".to_owned()),
        ),
    ];
    all.into_iter()
        .filter_map(|(key, value)| {
            value.map(|value| Pair {
                key: key.to_owned(),
                value,
            })
        })
        .collect()
}

fn instance(i: &aws::DbInstance) -> InstanceInfo {
    let group = i.db_subnet_group();
    let subnets = group.map(|g| g.subnets()).unwrap_or_default();
    InstanceInfo {
        instance: Instance {
            id: owned(i.db_instance_identifier()),
            engine: owned(i.engine()),
            engine_version: owned(i.engine_version()),
            status: owned(i.db_instance_status()),
            instance_class: owned(i.db_instance_class()),
            cluster_id: text(i.db_cluster_identifier()),
            vpc_id: text(group.and_then(|g| g.vpc_id())),
            availability_zone: text(i.availability_zone()),
            multi_az: i.multi_az().unwrap_or(false),
            port: i.endpoint().and_then(|e| e.port()),
            storage: i.allocated_storage().unwrap_or(0),
            created_at: iso(i.instance_create_time()),
        },
        subnet_group: text(group.and_then(|g| g.db_subnet_group_name())),
        subnet_ids: subnets
            .iter()
            .map(|s| owned(s.subnet_identifier()))
            .collect(),
        security_group_ids: group_ids(i.vpc_security_groups()),
        arn: owned(i.db_instance_arn()),
        database_name: text(i.db_name()),
        username: owned(i.master_username()),
        secret_arn: text(i.master_user_secret().and_then(|s| s.secret_arn())),
        storage_type: owned(i.storage_type()),
        encrypted: i.storage_encrypted().unwrap_or(false),
        publicly_accessible: i.publicly_accessible().unwrap_or(false),
        deletion_protection: i.deletion_protection().unwrap_or(false),
        backup_days: i.backup_retention_period().unwrap_or(0),
        backup_window: owned(i.preferred_backup_window()),
        maintenance_window: owned(i.preferred_maintenance_window()),
        parameter_groups: i
            .db_parameter_groups()
            .iter()
            .map(|g| AppliedGroup {
                name: owned(g.db_parameter_group_name()),
                status: owned(g.parameter_apply_status()),
            })
            .collect(),
        pending: pending(i.pending_modified_values()),
        replica_of: text(i.read_replica_source_db_instance_identifier()),
        replicas: i.read_replica_db_instance_identifiers().to_vec(),
        tags: pairs(i.tag_list()),
    }
}

fn cluster(c: &aws::DbCluster) -> ClusterInfo {
    ClusterInfo {
        cluster: Cluster {
            id: owned(c.db_cluster_identifier()),
            engine: owned(c.engine()),
            engine_version: owned(c.engine_version()),
            status: owned(c.status()),
            vpc_id: None,
            port: c.port(),
            members: c
                .db_cluster_members()
                .iter()
                .map(|m| Member {
                    id: owned(m.db_instance_identifier()),
                    writer: m.is_cluster_writer().unwrap_or(false),
                })
                .collect(),
            created_at: iso(c.cluster_create_time()),
        },
        subnet_group: text(c.db_subnet_group()),
        subnet_ids: vec![],
        security_group_ids: group_ids(c.vpc_security_groups()),
        arn: owned(c.db_cluster_arn()),
        database_name: text(c.database_name()),
        username: owned(c.master_username()),
        secret_arn: text(c.master_user_secret().and_then(|s| s.secret_arn())),
        encrypted: c.storage_encrypted().unwrap_or(false),
        deletion_protection: c.deletion_protection().unwrap_or(false),
        http_endpoint: c.http_endpoint_enabled().unwrap_or(false),
        backup_days: c.backup_retention_period().unwrap_or(0),
        parameter_group: text(c.db_cluster_parameter_group()),
        tags: pairs(c.tag_list()),
    }
}

fn snapshot(s: &aws::DbSnapshot) -> Snapshot {
    Snapshot {
        id: owned(s.db_snapshot_identifier()),
        kind: Kind::Instance,
        source_id: owned(s.db_instance_identifier()),
        snapshot_type: owned(s.snapshot_type()),
        status: owned(s.status()),
        engine: owned(s.engine()),
        engine_version: owned(s.engine_version()),
        storage: s.allocated_storage().unwrap_or(0),
        encrypted: s.encrypted().unwrap_or(false),
        created_at: iso(s.snapshot_create_time()),
    }
}

/// The checks made it a whole number in range.
fn int(value: f64) -> i32 {
    value as i32
}

#[async_trait]
impl DatabaseStore for AwsDatabaseStore {
    async fn instances(&self) -> R<Vec<InstanceInfo>> {
        let found = all!(self.rds().await?.describe_db_instances());
        Ok(found.iter().map(instance).collect())
    }

    async fn instance(&self, id: &str) -> R<InstanceInfo> {
        let request = self.rds().await?.describe_db_instances();
        let out = request
            .db_instance_identifier(id)
            .send()
            .await
            .map_err(aws_failure)?;
        out.db_instances()
            .first()
            .map(instance)
            .ok_or(RdsError::NotFound)
    }

    async fn clusters(&self) -> R<Vec<ClusterInfo>> {
        let found = all!(self.rds().await?.describe_db_clusters());
        Ok(found.iter().map(cluster).collect())
    }

    async fn cluster(&self, id: &str) -> R<ClusterInfo> {
        let request = self.rds().await?.describe_db_clusters();
        let out = request
            .db_cluster_identifier(id)
            .send()
            .await
            .map_err(aws_failure)?;
        out.db_clusters()
            .first()
            .map(cluster)
            .ok_or(RdsError::NotFound)
    }

    async fn events(&self, id: &str, kind: Kind) -> R<Vec<Event>> {
        let source = match kind {
            Kind::Instance => aws::SourceType::DbInstance,
            Kind::Cluster => aws::SourceType::DbCluster,
        };
        let request = self.rds().await?.describe_events();
        let found = all!(
            request
                .source_identifier(id)
                .source_type(source)
                .duration(1440)
        );
        Ok(found
            .iter()
            .map(|e| Event {
                at: iso(e.date()),
                message: owned(e.message()),
            })
            .collect())
    }

    async fn logs(&self, id: &str) -> R<Vec<LogFile>> {
        let request = self.rds().await?.describe_db_log_files();
        let found = all!(request.db_instance_identifier(id));
        Ok(found
            .iter()
            .map(|f| LogFile {
                name: owned(f.log_file_name()),
                size: f.size().unwrap_or(0),
                written_at: f.last_written().filter(|t| *t != 0).map(iso_from_millis),
            })
            .collect())
    }

    async fn log(&self, id: &str, file: &str) -> R<String> {
        let request = self.rds().await?.download_db_log_file_portion();
        let out = request
            .db_instance_identifier(id)
            .log_file_name(file)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.log_file_data()))
    }

    async fn snapshots(&self) -> R<Vec<Snapshot>> {
        let rds = self.rds().await?;
        let instances = all!(rds.describe_db_snapshots());
        let clusters = all!(rds.describe_db_cluster_snapshots());
        let of_instances = instances.iter().map(snapshot);
        let of_clusters = clusters.iter().map(|s| Snapshot {
            id: owned(s.db_cluster_snapshot_identifier()),
            kind: Kind::Cluster,
            source_id: owned(s.db_cluster_identifier()),
            snapshot_type: owned(s.snapshot_type()),
            status: owned(s.status()),
            engine: owned(s.engine()),
            engine_version: owned(s.engine_version()),
            storage: s.allocated_storage().unwrap_or(0),
            encrypted: s.storage_encrypted().unwrap_or(false),
            created_at: iso(s.snapshot_create_time()),
        });
        Ok(of_instances.chain(of_clusters).collect())
    }

    async fn subnet_groups(&self) -> R<Vec<SubnetGroup>> {
        let found = all!(self.rds().await?.describe_db_subnet_groups());
        Ok(found
            .iter()
            .map(|g| SubnetGroup {
                name: owned(g.db_subnet_group_name()),
                description: owned(g.db_subnet_group_description()),
                status: owned(g.subnet_group_status()),
                vpc_id: text(g.vpc_id()),
                subnets: g
                    .subnets()
                    .iter()
                    .map(|s| Subnet {
                        id: owned(s.subnet_identifier()),
                        zone: owned(s.subnet_availability_zone().and_then(|z| z.name())),
                    })
                    .collect(),
            })
            .collect())
    }

    async fn parameter_groups(&self) -> R<Vec<ParameterGroup>> {
        let found = all!(self.rds().await?.describe_db_parameter_groups());
        Ok(found
            .iter()
            .map(|g| ParameterGroup {
                name: owned(g.db_parameter_group_name()),
                family: owned(g.db_parameter_group_family()),
                description: owned(g.description()),
            })
            .collect())
    }

    async fn parameters(&self, group: &str) -> R<Vec<Parameter>> {
        let request = self.rds().await?.describe_db_parameters();
        let found = all!(request.db_parameter_group_name(group));
        Ok(found
            .iter()
            .map(|p| Parameter {
                name: owned(p.parameter_name()),
                value: text(p.parameter_value()),
                source: owned(p.source()),
                apply_type: owned(p.apply_type()),
                modifiable: p.is_modifiable().unwrap_or(false),
                description: text(p.description()),
            })
            .collect())
    }

    async fn versions(&self, engine: &str) -> R<Vec<String>> {
        let found = all!(
            self.rds()
                .await?
                .describe_db_engine_versions()
                .engine(engine)
        );
        Ok(found.iter().map(|v| owned(v.engine_version())).collect())
    }

    async fn default_version(&self, engine: &str) -> R<String> {
        let request = self.rds().await?.describe_db_engine_versions();
        let out = send!(request.engine(engine).default_only(true));
        let first = out.db_engine_versions().first();
        Ok(owned(first.and_then(|v| v.engine_version())))
    }

    async fn classes(&self, engine: &str, version: &str) -> R<Vec<String>> {
        let request = self.rds().await?.describe_orderable_db_instance_options();
        let found = all!(request.engine(engine).engine_version(version));
        Ok(found.iter().map(|o| owned(o.db_instance_class())).collect())
    }

    async fn default_vpc(&self) -> R<Option<String>> {
        let found = all!(self.ec2().await?.describe_vpcs());
        let own = found.iter().find(|v| v.is_default().unwrap_or(false));
        Ok(own.and_then(|v| text(v.vpc_id())))
    }

    async fn security_groups(&self, vpc: &str) -> R<Vec<SecurityGroup>> {
        let of_vpc = aws_sdk_ec2::types::Filter::builder()
            .name("vpc-id")
            .values(vpc)
            .build();
        let request = self.ec2().await?.describe_security_groups();
        let found = all!(request.filters(of_vpc));
        Ok(found
            .iter()
            .map(|g| SecurityGroup {
                id: owned(g.group_id()),
                is_default: g.group_name() == Some("default"),
            })
            .collect())
    }

    async fn create_instance(&self, new: &NewInstance) -> R<()> {
        let request = self.rds().await?.create_db_instance();
        explain!(
            request
                .db_instance_identifier(&new.id)
                .engine(&new.engine)
                .engine_version(&new.engine_version)
                .db_instance_class(&new.instance_class)
                .allocated_storage(int(new.storage))
                .storage_type(&new.storage_type)
                .master_username(&new.username)
                .manage_master_user_password(true)
                .set_db_name(text(Some(&new.database_name)))
                .set_db_subnet_group_name(text(Some(&new.subnet_group)))
                .set_vpc_security_group_ids(Some(new.security_group_ids.clone()))
                .multi_az(new.multi_az)
                .backup_retention_period(int(new.backup_days))
                .deletion_protection(new.deletion_protection)
                // The emulator's default is public.
                .publicly_accessible(false)
        );
        Ok(())
    }

    async fn modify_instance(&self, id: &str, changes: &Changes) -> R<()> {
        let request = self.rds().await?.modify_db_instance();
        explain!(
            request
                .db_instance_identifier(id)
                .set_db_instance_class(changes.instance_class.clone())
                .set_allocated_storage(changes.storage.map(int))
                .set_deletion_protection(changes.deletion_protection)
                .apply_immediately(changes.apply_now)
        );
        Ok(())
    }

    async fn run_action(&self, id: &str, action: Action) -> R<()> {
        let rds = self.rds().await?;
        match action {
            Action::Start => {
                send!(rds.start_db_instance().db_instance_identifier(id));
            }
            Action::Stop => {
                send!(rds.stop_db_instance().db_instance_identifier(id));
            }
            Action::Reboot => {
                send!(rds.reboot_db_instance().db_instance_identifier(id));
            }
        }
        Ok(())
    }

    async fn delete_instance(&self, id: &str, final_snapshot: &str) -> R<()> {
        let request = self.rds().await?.delete_db_instance();
        explain!(
            request
                .db_instance_identifier(id)
                .skip_final_snapshot(final_snapshot.is_empty())
                .set_final_db_snapshot_identifier(text(Some(final_snapshot)))
                .delete_automated_backups(true)
        );
        Ok(())
    }

    async fn snapshot(&self, id: &str) -> R<Snapshot> {
        let request = self.rds().await?.describe_db_snapshots();
        let out = send!(request.db_snapshot_identifier(id));
        out.db_snapshots()
            .first()
            .map(snapshot)
            .ok_or(RdsError::SnapshotNotFound)
    }

    async fn create_snapshot(&self, database: &str, id: &str) -> R<()> {
        let request = self.rds().await?.create_db_snapshot();
        explain!(
            request
                .db_instance_identifier(database)
                .db_snapshot_identifier(id)
        );
        Ok(())
    }

    async fn delete_snapshot(&self, id: &str) -> R<()> {
        let request = self.rds().await?.delete_db_snapshot();
        send!(request.db_snapshot_identifier(id));
        Ok(())
    }

    async fn restore(&self, restore: &Restore) -> R<()> {
        let request = self.rds().await?.restore_db_instance_from_db_snapshot();
        explain!(
            request
                .db_snapshot_identifier(&restore.snapshot_id)
                .db_instance_identifier(&restore.id)
                .db_instance_class(&restore.instance_class)
                .set_db_subnet_group_name(text(Some(&restore.subnet_group)))
                .set_vpc_security_group_ids(Some(restore.security_group_ids.clone()))
                .deletion_protection(restore.deletion_protection)
                .manage_master_user_password(true)
                .publicly_accessible(false)
        );
        Ok(())
    }
}
