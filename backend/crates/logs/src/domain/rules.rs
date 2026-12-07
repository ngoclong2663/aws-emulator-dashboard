//! Pure rules: limits, and an Insights result as a table.

use super::ResultField;

pub const EVENTS_MAX: i32 = 100;
pub const SEARCH_READ_MAX: usize = 1000;
pub const SEARCH_SHOW_MAX: usize = 200;
pub const SEARCH_PAGE: i32 = 500;
pub const STREAMS_MAX: i32 = 50;
pub const INSIGHTS_WAIT_MS: u64 = 6000;
pub const INSIGHTS_POLL_MS: u64 = 250;

/// A log group's ARN without the ":*" DescribeLogGroups adds.
pub fn group_arn(arn: &str) -> String {
    arn.strip_suffix(":*").unwrap_or(arn).to_owned()
}

/// The fields of the rows in the order they first appear (without @ptr), and each row's values.
pub fn table(results: &[Vec<ResultField>]) -> (Vec<String>, Vec<Vec<String>>) {
    let mut fields: Vec<String> = Vec::new();
    for row in results {
        for f in row {
            if let Some(name) = f.field.as_deref()
                && !name.is_empty()
                && name != "@ptr"
                && !fields.iter().any(|x| x == name)
            {
                fields.push(name.to_owned());
            }
        }
    }
    let rows = results
        .iter()
        .map(|row| {
            fields
                .iter()
                .map(|name| {
                    row.iter()
                        .find(|f| f.field.as_deref() == Some(name.as_str()))
                        .and_then(|f| f.value.clone())
                        .unwrap_or_default()
                })
                .collect()
        })
        .collect();
    (fields, rows)
}

/// What an Insights query that ended without results says.
pub fn ended(status: &str) -> Option<&'static str> {
    match status {
        "Failed" => Some("The query failed"),
        "Cancelled" => Some("The query was cancelled"),
        "Timeout" => Some("The query timed out"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(field: &str, value: &str) -> ResultField {
        ResultField {
            field: Some(field.into()),
            value: Some(value.into()),
        }
    }

    #[test]
    fn makes_a_table() {
        let results = vec![
            vec![f("@timestamp", "t1"), f("@ptr", "p")],
            vec![f("@message", "m"), f("@timestamp", "t2")],
        ];
        let (fields, rows) = table(&results);
        assert_eq!(fields, ["@timestamp", "@message"]);
        assert_eq!(rows, [vec!["t1", ""], vec!["t2", "m"]]);
        assert_eq!(
            group_arn("arn:aws:logs:x:1:log-group:/a:*"),
            "arn:aws:logs:x:1:log-group:/a"
        );
        assert_eq!(ended("Timeout"), Some("The query timed out"));
        assert_eq!(ended("Running"), None);
    }
}
