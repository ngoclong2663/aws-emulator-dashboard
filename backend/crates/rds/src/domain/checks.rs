//! What a request must look like, the same rules as `web/src/features/rds/schemas/rds-schemas.ts`.

use super::{Changes, NewInstance, Restore, rules};

pub type Problem = (&'static str, String);
type Check = Result<(), Problem>;

const WORD: &str = "Start with a letter, then letters, digits and underscores";
const STORAGE: &str = "Storage: 20–65536 GiB";

fn ensure(ok: bool, field: &'static str, message: &str) -> Check {
    if ok {
        Ok(())
    } else {
        Err((field, message.to_owned()))
    }
}

/// An identifier of a new database or snapshot, already trimmed and in lower case.
pub fn name(id: &str, max: usize, field: &'static str) -> Check {
    ensure(!id.is_empty(), field, "Enter an identifier")?;
    let short = id.chars().count() <= max;
    ensure(short, field, &format!("At most {max} characters"))?;
    ensure(
        rules::is_lower_name(id),
        field,
        "Start with a letter, then letters, digits and hyphens",
    )?;
    ensure(
        !id.ends_with('-') && !id.contains("--"),
        field,
        "Don't end with a hyphen, or put two together",
    )
}

pub fn database_name(id: &str, field: &'static str) -> Check {
    name(id, 63, field)
}

pub fn snapshot_name(id: &str, field: &'static str) -> Check {
    name(id, 255, field)
}

pub fn snapshot_ref(id: &str, field: &'static str) -> Check {
    ensure(rules::is_snapshot(id), field, "Not a snapshot identifier")
}

fn class(value: &str) -> Check {
    ensure(rules::is_class(value), "instanceClass", "Choose a class")
}

/// Whole numbers only, as a JSON number may have a fraction.
fn whole(value: f64, min: f64, max: f64) -> bool {
    value.fract() == 0.0 && (min..=max).contains(&value)
}

fn storage(value: f64) -> Check {
    ensure(whole(value, 20.0, 65536.0), "storage", STORAGE)
}

fn network(subnet_group: &str, groups: &[String]) -> Check {
    ensure(
        subnet_group.is_empty() || rules::is_subnet_group(subnet_group),
        "subnetGroup",
        "Choose a subnet group",
    )?;
    ensure(
        groups.iter().all(|g| rules::is_group_id(g)),
        "securityGroupIds",
        "Not a security group ID",
    )?;
    ensure(
        groups.len() <= 5,
        "securityGroupIds",
        "At most 5 security groups",
    )?;
    let mut unique: Vec<_> = groups.iter().collect();
    unique.sort();
    unique.dedup();
    ensure(
        unique.len() == groups.len(),
        "securityGroupIds",
        "Choose each security group once",
    )
}

/// Words an engine keeps for itself. The emulator accepts most of them, AWS doesn't.
fn reserved(engine: &str, word: &str) -> bool {
    let word = word.to_ascii_lowercase();
    word == "rdsadmin" || (engine == "postgres" && (word == "admin" || word == "user"))
}

pub fn instance(new: &NewInstance) -> Check {
    database_name(&new.id, "id")?;
    ensure(
        ["postgres", "mysql", "mariadb"].contains(&new.engine.as_str()),
        "engine",
        "Choose PostgreSQL, MySQL or MariaDB",
    )?;
    ensure(
        rules::is_version(&new.engine_version),
        "engineVersion",
        "Choose a version",
    )?;
    class(&new.instance_class)?;
    storage(new.storage)?;
    ensure(
        ["gp2", "gp3"].contains(&new.storage_type.as_str()),
        "storageType",
        "Choose gp2 or gp3",
    )?;
    ensure(rules::is_word(&new.username), "username", WORD)?;
    ensure(
        new.database_name.is_empty() || rules::is_word(&new.database_name),
        "databaseName",
        WORD,
    )?;
    network(&new.subnet_group, &new.security_group_ids)?;
    ensure(
        whole(new.backup_days, 0.0, 35.0),
        "backupDays",
        "Backups: 0–35 days",
    )?;
    let postgres = new.engine == "postgres";
    let max = if postgres { 63 } else { 16 };
    ensure(
        new.username.len() <= max,
        "username",
        &format!("At most {max} characters"),
    )?;
    ensure(
        !reserved(&new.engine, &new.username),
        "username",
        "The engine keeps this name for itself",
    )?;
    let max = if postgres { 63 } else { 64 };
    ensure(
        new.database_name.len() <= max,
        "databaseName",
        &format!("At most {max} characters"),
    )
}

pub fn changes(c: &Changes) -> Check {
    if let Some(value) = &c.instance_class {
        class(value)?;
    }
    if let Some(value) = c.storage {
        storage(value)?;
    }
    Ok(())
}

/// The current size is allowed: it cancels a change that waits.
pub fn growth(current: i32, wanted: f64) -> Check {
    let current = f64::from(current);
    let least = (current * 11.0 / 10.0).ceil();
    ensure(
        wanted == current || wanted * 10.0 >= current * 11.0,
        "storage",
        &format!("Storage only grows, by at least 10%: {least} GiB or more"),
    )
}

pub fn restore(r: &Restore) -> Check {
    snapshot_ref(&r.snapshot_id, "snapshotId")?;
    database_name(&r.id, "id")?;
    class(&r.instance_class)?;
    network(&r.subnet_group, &r.security_group_ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new() -> NewInstance {
        NewInstance {
            id: "shop".into(),
            engine: "postgres".into(),
            engine_version: "17.9".into(),
            instance_class: "db.t3.micro".into(),
            storage: 20.0,
            storage_type: "gp3".into(),
            username: "app".into(),
            backup_days: 1.0,
            ..NewInstance::default()
        }
    }

    fn field(change: impl Fn(&mut NewInstance)) -> &'static str {
        let mut n = new();
        change(&mut n);
        instance(&n).err().map_or("", |(field, _)| field)
    }

    #[test]
    fn accepts_what_aws_accepts() {
        assert_eq!(field(|_| ()), "");
        assert_eq!(field(|n| n.username = "postgres".into()), "");
        assert_eq!(field(|n| n.username = "u".repeat(63)), "");
        assert_eq!(
            field(|n| {
                n.engine = "mysql".into();
                n.username = "admin".into();
                n.database_name = "d".repeat(64);
            }),
            ""
        );
        assert_eq!(field(|n| n.backup_days = 0.0), "");
        assert_eq!(field(|n| n.subnet_group = "a b.c_d".into()), "");
    }

    #[test]
    fn names_the_wrong_field() {
        for id in ["", "1a", "a-", "a--b", "a_b", "é", &"a".repeat(64)] {
            assert_eq!(field(|n| n.id = id.into()), "id", "{id}");
        }
        for storage in [19.0, 65537.0, 20.5, f64::NAN] {
            assert_eq!(field(|n| n.storage = storage), "storage", "{storage}");
        }
        for name in [
            "",
            "admin",
            "USER",
            "rdsadmin",
            "1a",
            "a b",
            &"u".repeat(64),
        ] {
            assert_eq!(field(|n| n.username = name.into()), "username", "{name}");
        }
        let long = |n: &mut NewInstance| {
            n.engine = "mariadb".into();
            n.username = "u".repeat(17);
        };
        assert_eq!(field(long), "username");
        for name in ["a-b", "1a", &"d".repeat(64)] {
            assert_eq!(field(|n| n.database_name = name.into()), "databaseName");
        }
        assert_eq!(field(|n| n.engine = "oracle-ee".into()), "engine");
        assert_eq!(field(|n| n.engine_version = "x".into()), "engineVersion");
        assert_eq!(field(|n| n.instance_class = "t3".into()), "instanceClass");
        assert_eq!(field(|n| n.storage_type = "io1".into()), "storageType");
        assert_eq!(field(|n| n.backup_days = 36.0), "backupDays");
        assert_eq!(field(|n| n.subnet_group = "a/b".into()), "subnetGroup");
        let twice = vec!["sg-00000001".to_owned(); 2];
        let groups = |n: &mut NewInstance| n.security_group_ids = twice.clone();
        assert_eq!(field(groups), "securityGroupIds");
    }

    #[test]
    fn storage_grows_by_a_tenth() {
        assert!(growth(20, 20.0).is_ok());
        assert!(growth(20, 22.0).is_ok());
        assert!(growth(25, 28.0).is_ok());
        assert!(growth(20, 21.0).is_err());
        assert!(growth(25, 27.0).is_err());
        assert!(growth(40, 30.0).is_err());
    }
}
