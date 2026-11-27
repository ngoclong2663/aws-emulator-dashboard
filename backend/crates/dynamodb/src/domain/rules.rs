//! Pure DynamoDB rules, unit tested.

use std::sync::LazyLock;

use regex::Regex;

use super::{AttrValue, Item, KeyAttribute, KeyCondition, KeyType, SortCondition, SortOperator};

static NUMBER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^-?\d+(\.\d+)?([eE][+-]?\d+)?$").expect("valid regex"));
static TABLE_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-zA-Z0-9_.-]{3,255}$").expect("valid regex"));

pub fn validate_table_name(name: &str) -> Result<(), &'static str> {
    if !(3..=255).contains(&name.len()) {
        return Err("Use 3 to 255 characters");
    }
    if !TABLE_NAME.is_match(name) {
        return Err("Use letters, digits, underscores, hyphens and dots only");
    }
    Ok(())
}

/// A key value typed for its attribute: numbers are checked, binary is base64 as given.
pub fn key_value(attr: &KeyAttribute, raw: &str) -> Result<AttrValue, String> {
    match attr.kind {
        KeyType::N if NUMBER.is_match(raw.trim()) => Ok(AttrValue::N(raw.trim().to_owned())),
        KeyType::N => Err(format!("{} is a number key: enter a number", attr.name)),
        KeyType::B => Ok(AttrValue::B(raw.to_owned())),
        KeyType::S => Ok(AttrValue::S(raw.to_owned())),
    }
}

/// Builds `#pk = :pk [AND <sort condition>]`. Placeholders for every name and value:
/// reserved keywords (status, name, total…) are enforced by the emulator.
pub fn key_condition(
    pk: &KeyAttribute,
    sk: Option<&KeyAttribute>,
    partition_value: &str,
    sort: Option<&SortCondition>,
) -> Result<KeyCondition, String> {
    let mut condition = KeyCondition {
        expression: "#pk = :pk".into(),
        names: vec![("#pk".into(), pk.name.clone())],
        values: vec![(":pk".into(), key_value(pk, partition_value)?)],
    };
    let Some(sort) = sort else {
        return Ok(condition);
    };
    let sk = sk.ok_or("This table or index has no sort key")?;
    condition.names.push(("#sk".into(), sk.name.clone()));
    condition
        .values
        .push((":sk".into(), key_value(sk, &sort.value)?));
    let clause = match sort.operator {
        SortOperator::BeginsWith => " AND begins_with(#sk, :sk)".to_owned(),
        SortOperator::Between => {
            let second = sort
                .value2
                .as_deref()
                .filter(|v| !v.is_empty())
                .ok_or("Enter both values for between")?;
            condition
                .values
                .push((":sk2".into(), key_value(sk, second)?));
            " AND #sk BETWEEN :sk AND :sk2".to_owned()
        }
        op => {
            let symbol = match op {
                SortOperator::Eq => "=",
                SortOperator::Lt => "<",
                SortOperator::Le => "<=",
                SortOperator::Gt => ">",
                _ => ">=",
            };
            format!(" AND #sk {symbol} :sk")
        }
    };
    condition.expression.push_str(&clause);
    Ok(condition)
}

/// The item must carry each key attribute with the declared type.
pub fn check_item_keys(item: &Item, keys: &[&KeyAttribute]) -> Result<(), (String, KeyType)> {
    for key in keys {
        let ok = matches!(
            (item.get(&key.name), key.kind),
            (Some(AttrValue::S(_)), KeyType::S)
                | (Some(AttrValue::N(_)), KeyType::N)
                | (Some(AttrValue::B(_)), KeyType::B)
        );
        if !ok {
            return Err((key.name.clone(), key.kind));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attr(name: &str, kind: KeyType) -> KeyAttribute {
        KeyAttribute {
            name: name.into(),
            kind,
        }
    }

    #[test]
    fn builds_begins_with_condition() {
        let sort = SortCondition {
            operator: SortOperator::BeginsWith,
            value: "2026-".into(),
            value2: None,
        };
        let c = key_condition(
            &attr("customerId", KeyType::S),
            Some(&attr("orderId", KeyType::S)),
            "cust-1",
            Some(&sort),
        )
        .unwrap();
        assert_eq!(c.expression, "#pk = :pk AND begins_with(#sk, :sk)");
        assert_eq!(c.names[1], ("#sk".into(), "orderId".into()));
    }

    #[test]
    fn between_needs_two_values() {
        let sort = SortCondition {
            operator: SortOperator::Between,
            value: "1".into(),
            value2: None,
        };
        assert!(
            key_condition(
                &attr("p", KeyType::S),
                Some(&attr("n", KeyType::N)),
                "x",
                Some(&sort)
            )
            .is_err()
        );
    }

    #[test]
    fn number_keys_are_checked() {
        assert!(key_value(&attr("n", KeyType::N), "12.5").is_ok());
        assert!(key_value(&attr("n", KeyType::N), "twelve").is_err());
    }

    #[test]
    fn dynamodb_json_round_trips() {
        let json = r#"{"a":{"S":"x"},"b":{"N":"1"},"c":{"BOOL":true},"d":{"NULL":true},"e":{"L":[{"SS":["p","q"]}]},"f":{"M":{"g":{"B":"AQI="}}}}"#;
        let item: Item = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&item).unwrap(), json);
    }

    #[test]
    fn item_keys_must_match_types() {
        let item: Item = serde_json::from_str(r#"{"id":{"N":"1"}}"#).unwrap();
        assert!(check_item_keys(&item, &[&attr("id", KeyType::N)]).is_ok());
        assert!(check_item_keys(&item, &[&attr("id", KeyType::S)]).is_err());
    }
}
