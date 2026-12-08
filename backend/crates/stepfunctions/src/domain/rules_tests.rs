//! The rules against what the console's rules.ts answers for the same inputs.
//!
//! `testdata/rules.json` was written by running the console's `src/server/stepfunctions/rules.ts`
//! on fixed inputs (task resources, definitions, histories with their executions, causes, numbers).

use serde_json::{Value, json};

use super::*;
use crate::domain::model::{EventDetails, HistoryEvent};

const REGION: &str = "us-east-1";
const ACCOUNT: &str = "000000000000";

fn cases() -> Value {
    serde_json::from_str(include_str!("../../testdata/rules.json")).expect("rules.json")
}

fn list<'a>(v: &'a Value, key: &str) -> &'a Vec<Value> {
    v[key]
        .as_array()
        .unwrap_or_else(|| panic!("{key} is a list"))
}

fn needs_json(needs: &[Need]) -> Value {
    needs
        .iter()
        .map(|n| json!({ "action": n.action, "resource": n.resource }))
        .collect()
}

fn opt_str(v: &Value) -> Option<String> {
    v.as_str().map(str::to_owned)
}

fn event(v: &Value) -> HistoryEvent {
    let d = &v["details"];
    HistoryEvent {
        id: v["id"].as_i64().expect("id"),
        previous_id: v["previousId"].as_i64(),
        kind: v["type"].as_str().expect("type").to_owned(),
        timestamp: opt_str(&v["timestamp"]),
        details: EventDetails {
            name: opt_str(&d["name"]),
            input: opt_str(&d["input"]),
            output: opt_str(&d["output"]),
            parameters: opt_str(&d["parameters"]),
            error: opt_str(&d["error"]),
            cause: opt_str(&d["cause"]),
            index: d["index"].as_i64(),
        },
    }
}

#[test]
fn task_info_matches_the_console() {
    for case in list(&cases(), "taskInfo") {
        let resource = case["resource"].as_str().unwrap();
        let got = task_info(resource, Some(&case["params"]), REGION, ACCOUNT);
        let got = json!({ "target": got.target, "waitsForToken": got.waits_for_token, "needs": needs_json(&got.needs) });
        assert_eq!(got, case["out"], "taskInfo({resource}, {})", case["params"]);
    }
}

#[test]
fn parse_definition_matches_the_console() {
    for case in list(&cases(), "parse") {
        let definition = case["definition"].as_str().unwrap();
        match parse_definition(definition, REGION, ACCOUNT) {
            Ok(p) => {
                let tasks: Value = p
                    .tasks
                    .iter()
                    .map(|t| json!({ "state": t.state, "needs": needs_json(&t.needs) }))
                    .collect();
                let timeout = p.timeout_seconds.map(|t| {
                    if t.fract() == 0.0 {
                        json!(t as i64)
                    } else {
                        json!(t)
                    }
                });
                let got = json!({
                    "startAt": p.start_at,
                    "timeoutSeconds": timeout,
                    "states": serde_json::to_value(&p.states).unwrap(),
                    "tasks": tasks,
                });
                assert_eq!(got, case["out"], "parseDefinition({definition})");
            }
            Err(message) => assert_eq!(
                Some(message.as_str()),
                case["error"].as_str(),
                "parseDefinition({definition})"
            ),
        }
    }
}

#[test]
fn the_parsed_order_is_the_run_order() {
    let all = cases();
    let first = &list(&all, "parse")[0];
    let p = parse_definition(first["definition"].as_str().unwrap(), REGION, ACCOUNT).unwrap();
    let names: Vec<(&str, i64)> = p
        .states
        .iter()
        .map(|s| (s.name.as_str(), s.depth))
        .collect();
    assert_eq!(
        names,
        [
            ("Start", 0),
            ("Choose", 0),
            ("Call", 0),
            ("Done", 0),
            ("Oops", 0),
            ("Fan", 0),
            ("A1", 1),
            ("A2", 1),
            ("B1", 1),
            ("Bx", 1),
            ("Loop", 0),
            ("Each", 1),
            ("Old", 0),
            ("It", 1),
            ("10", 0),
            ("Orphan", 0),
            ("NoType", 0),
        ]
    );
    assert!(
        p.states
            .iter()
            .find(|s| s.name == "Orphan")
            .unwrap()
            .unreachable
    );
}

#[test]
fn steps_and_explanations_match_the_console() {
    for case in list(&cases(), "scenarios") {
        let name = case["name"].as_str().unwrap();
        let events: Vec<HistoryEvent> = list(case, "events").iter().map(event).collect();
        let status = case["status"].as_str().unwrap();
        let (steps, waiting) = steps_of(&events, status);
        assert_eq!(
            serde_json::to_value(&steps).unwrap(),
            case["steps"],
            "steps of {name}"
        );
        assert_eq!(
            serde_json::to_value(&waiting).unwrap(),
            case["waiting"],
            "waiting of {name}"
        );
        let (verdict, checks) = explain_execution(&ExplainInput {
            status,
            error: case["error"].as_str(),
            cause: case["cause"].as_str(),
            definition: case["definition"].as_str(),
            role_name: case["roleName"].as_str().unwrap(),
            steps: &steps,
            waiting: waiting.as_ref(),
            ms: case["ms"].as_i64(),
            redrive_count: case["redriveCount"].as_i64().unwrap(),
        });
        assert_eq!(
            Some(verdict.as_str()),
            case["verdict"].as_str(),
            "verdict of {name}"
        );
        assert_eq!(
            serde_json::to_value(&checks).unwrap(),
            case["checks"],
            "checks of {name}"
        );
    }
}

#[test]
fn tokens_match_the_console() {
    for case in list(&cases(), "tokens") {
        let parameters = case["parameters"].as_str();
        assert_eq!(
            json!(tokens_in(parameters)),
            case["out"],
            "tokensIn({parameters:?})"
        );
    }
}

#[test]
fn causes_match_the_console() {
    let all = cases();
    for case in list(&all, "denied") {
        let cause = case["cause"].as_str();
        let got = denied_of(cause)
            .map(|(action, resource)| json!({ "action": action, "resource": resource }));
        assert_eq!(
            got.unwrap_or(Value::Null),
            case["out"],
            "deniedOf({cause:?})"
        );
    }
    for case in list(&all, "functionError") {
        let cause = case["cause"].as_str();
        let got = function_error_of(cause)
            .map(|(kind, message)| json!({ "type": kind, "message": message }));
        assert_eq!(
            got.unwrap_or(Value::Null),
            case["out"],
            "functionErrorOf({cause:?})"
        );
    }
}

#[test]
fn numbers_read_as_en_us() {
    for case in list(&cases(), "num") {
        let n = case["n"].as_f64().unwrap();
        assert_eq!(Some(num(n).as_str()), case["out"].as_str(), "num({n})");
    }
    assert_eq!(locale(1.15, 1), "1.2");
    assert_eq!(locale(1234.56, 1), "1,234.6");
    assert_eq!(locale(999.95, 1), "1,000");
}

#[test]
fn small_helpers() {
    assert_eq!(
        function_of("arn:aws:lambda:us-east-1:000000000000:function:f:live"),
        "f"
    );
    assert_eq!(function_of("000000000000:function:g:1"), "g");
    assert_eq!(function_of("h:2"), "h");
    assert_eq!(
        queue_arn_of("http://127.0.0.1:9397/000000000000/jobs/", REGION).as_deref(),
        Some("arn:aws:sqs:us-east-1:000000000000:jobs")
    );
    assert_eq!(queue_arn_of("nope", REGION), None);
    assert_eq!(
        role_name_of("arn:aws:iam::000000000000:role/path/to/r"),
        "r"
    );
    assert_eq!(plural(1.0, "state"), "1 state");
    assert_eq!(plural(1000.0, "state"), "1,000 states");
}
