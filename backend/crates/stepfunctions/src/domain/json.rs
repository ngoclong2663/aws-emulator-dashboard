//! `JSON.parse` and `JSON.stringify(v, null, 2)` as JavaScript does them, for definitions and
//! payloads: object keys in JavaScript's order (integer keys first, ascending, then the others as
//! written), numbers as JavaScript reads them (1.0 is 1), and V8's error messages, which the
//! console shows ("The definition isn't JSON: Unexpected end of JSON input").

use serde_json::{Map, Number, Value};

/// V8's message for each kind of error that names a position.
const PROPERTY_OR_BRACE: &str = "Expected property name or '}'";
const QUOTED_PROPERTY: &str = "Expected double-quoted property name";
const COLON: &str = "Expected ':' after property name";
const COMMA_OR_BRACE: &str = "Expected ',' or '}' after property value";
const COMMA_OR_BRACKET: &str = "Expected ',' or ']' after array element";
const UNTERMINATED_STRING: &str = "Unterminated string";
const BAD_CONTROL: &str = "Bad control character in string literal";
const BAD_ESCAPE: &str = "Bad escaped character";
const BAD_UNICODE: &str = "Bad Unicode escape";
const NO_NUMBER: &str = "No number after minus sign";
const FRACTION: &str = "Unterminated fractional number";
const EXPONENT: &str = "Exponent part is missing a number";
const AFTER_JSON: &str = "Unexpected non-whitespace character after JSON";

enum Fail {
    /// "Unexpected end of JSON input".
    End,
    /// "Unexpected token 'x', ..." at this position.
    Token(usize),
    /// "Unexpected number in JSON at position N".
    Number(usize),
    /// One of the messages above, at this position.
    At(&'static str, usize),
}

struct Parser<'a> {
    s: &'a [u16],
    i: usize,
}

const fn unit(c: char) -> u16 {
    c as u16
}

fn is_digit(c: u16) -> bool {
    (unit('0')..=unit('9')).contains(&c)
}

impl Parser<'_> {
    fn peek(&self) -> Option<u16> {
        self.s.get(self.i).copied()
    }

    fn space(&mut self) {
        while matches!(self.peek(), Some(c) if c == unit(' ') || c == unit('\t') || c == unit('\n') || c == unit('\r'))
        {
            self.i += 1;
        }
    }

    fn value(&mut self) -> Result<Value, Fail> {
        self.space();
        let Some(c) = self.peek() else {
            return Err(Fail::End);
        };
        match char::from_u32(u32::from(c)) {
            Some('{') => self.object(),
            Some('[') => self.array(),
            Some('"') => self.string().map(Value::String),
            Some('-' | '0'..='9') => self.number(),
            Some('t') => self.literal("true", Value::Bool(true)),
            Some('f') => self.literal("false", Value::Bool(false)),
            Some('n') => self.literal("null", Value::Null),
            _ => Err(Fail::Token(self.i)),
        }
    }

    fn literal(&mut self, word: &str, value: Value) -> Result<Value, Fail> {
        for w in word.encode_utf16() {
            match self.peek() {
                None => return Err(Fail::End),
                Some(c) if c == w => self.i += 1,
                Some(_) => return Err(Fail::Token(self.i)),
            }
        }
        Ok(value)
    }

    fn object(&mut self) -> Result<Value, Fail> {
        self.i += 1;
        let mut map = Map::new();
        self.space();
        if self.peek() == Some(unit('}')) {
            self.i += 1;
            return Ok(Value::Object(map));
        }
        let mut first = true;
        loop {
            self.space();
            if self.peek() != Some(unit('"')) {
                let message = if first {
                    PROPERTY_OR_BRACE
                } else {
                    QUOTED_PROPERTY
                };
                return Err(Fail::At(message, self.i));
            }
            first = false;
            let key = self.string()?;
            self.space();
            if self.peek() != Some(unit(':')) {
                return Err(Fail::At(COLON, self.i));
            }
            self.i += 1;
            let value = self.value()?;
            map.insert(key, value);
            self.space();
            match self.peek() {
                Some(c) if c == unit(',') => self.i += 1,
                Some(c) if c == unit('}') => {
                    self.i += 1;
                    return Ok(Value::Object(js_order(map)));
                }
                _ => return Err(Fail::At(COMMA_OR_BRACE, self.i)),
            }
        }
    }

    fn array(&mut self) -> Result<Value, Fail> {
        self.i += 1;
        let mut items = Vec::new();
        self.space();
        if self.peek() == Some(unit(']')) {
            self.i += 1;
            return Ok(Value::Array(items));
        }
        loop {
            items.push(self.value()?);
            self.space();
            match self.peek() {
                Some(c) if c == unit(',') => self.i += 1,
                Some(c) if c == unit(']') => {
                    self.i += 1;
                    return Ok(Value::Array(items));
                }
                _ => return Err(Fail::At(COMMA_OR_BRACKET, self.i)),
            }
        }
    }

    fn string(&mut self) -> Result<String, Fail> {
        self.i += 1;
        let mut out: Vec<u16> = Vec::new();
        loop {
            let Some(c) = self.peek() else {
                return Err(Fail::At(UNTERMINATED_STRING, self.i));
            };
            if c == unit('"') {
                self.i += 1;
                return Ok(String::from_utf16_lossy(&out));
            }
            if c < 0x20 {
                return Err(Fail::At(BAD_CONTROL, self.i));
            }
            if c != unit('\\') {
                out.push(c);
                self.i += 1;
                continue;
            }
            self.i += 1;
            let Some(e) = self.peek() else {
                return Err(Fail::End);
            };
            let plain = match char::from_u32(u32::from(e)) {
                Some('"') => Some('"'),
                Some('\\') => Some('\\'),
                Some('/') => Some('/'),
                Some('b') => Some('\u{8}'),
                Some('f') => Some('\u{c}'),
                Some('n') => Some('\n'),
                Some('r') => Some('\r'),
                Some('t') => Some('\t'),
                Some('u') => None,
                _ => return Err(Fail::At(BAD_ESCAPE, self.i)),
            };
            self.i += 1;
            if let Some(p) = plain {
                out.push(unit(p));
                continue;
            }
            let mut code: u16 = 0;
            for _ in 0..4 {
                let digit = self
                    .peek()
                    .and_then(|h| char::from_u32(u32::from(h)))
                    .and_then(|h| h.to_digit(16));
                let Some(d) = digit else {
                    return Err(Fail::At(BAD_UNICODE, self.i));
                };
                code = code * 16 + d as u16;
                self.i += 1;
            }
            out.push(code);
        }
    }

    fn digits(&mut self) {
        while matches!(self.peek(), Some(c) if is_digit(c)) {
            self.i += 1;
        }
    }

    fn number(&mut self) -> Result<Value, Fail> {
        let start = self.i;
        if self.peek() == Some(unit('-')) {
            self.i += 1;
            if !matches!(self.peek(), Some(c) if is_digit(c)) {
                return Err(Fail::At(NO_NUMBER, self.i));
            }
        }
        if self.peek() == Some(unit('0')) {
            self.i += 1;
            if matches!(self.peek(), Some(c) if is_digit(c)) {
                return Err(Fail::Number(self.i));
            }
        } else {
            self.digits();
        }
        if self.peek() == Some(unit('.')) {
            self.i += 1;
            if !matches!(self.peek(), Some(c) if is_digit(c)) {
                return Err(Fail::At(FRACTION, self.i));
            }
            self.digits();
        }
        if matches!(self.peek(), Some(c) if c == unit('e') || c == unit('E')) {
            self.i += 1;
            if matches!(self.peek(), Some(c) if c == unit('+') || c == unit('-')) {
                self.i += 1;
            }
            if !matches!(self.peek(), Some(c) if is_digit(c)) {
                return Err(Fail::At(EXPONENT, self.i));
            }
            self.digits();
        }
        let text = String::from_utf16_lossy(&self.s[start..self.i]);
        Ok(number_value(text.parse::<f64>().unwrap_or(f64::NAN)))
    }
}

/// A number as JavaScript holds it: whole numbers are integers (1.0 is 1), and a number too large
/// for a double is Infinity, which JSON writes as null.
pub fn number_value(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9.2e18 {
        Value::Number(Number::from(n as i64))
    } else {
        Number::from_f64(n).map_or(Value::Null, Value::Number)
    }
}

/// A canonical array index: "0", or digits without a leading zero, below 2^32 - 1.
fn array_index(key: &str) -> Option<u32> {
    if key.is_empty() || (key.len() > 1 && key.starts_with('0')) {
        return None;
    }
    if !key.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    key.parse::<u32>().ok().filter(|n| *n != u32::MAX)
}

/// `Object.keys` order: integer keys first, ascending, then the others in insertion order.
fn js_order(map: Map<String, Value>) -> Map<String, Value> {
    if !map.keys().any(|k| array_index(k).is_some()) {
        return map;
    }
    let mut indexed: Vec<(u32, String, Value)> = Vec::new();
    let mut others: Vec<(String, Value)> = Vec::new();
    for (k, v) in map {
        match array_index(&k) {
            Some(n) => indexed.push((n, k, v)),
            None => others.push((k, v)),
        }
    }
    indexed.sort_by_key(|(n, _, _)| *n);
    indexed
        .into_iter()
        .map(|(_, k, v)| (k, v))
        .chain(others)
        .collect()
}

/// " (line 2 column 5)" for a position: lines end at \n, \r or \r\n.
fn location(s: &[u16], pos: usize) -> String {
    let mut line = 1;
    let mut last: Option<usize> = None;
    let mut i = 0;
    while i < pos.min(s.len()) {
        let c = s[i];
        if c == unit('\r') && s.get(i + 1) == Some(&unit('\n')) && i + 1 < pos {
            i += 1;
            line += 1;
            last = Some(i);
        } else if c == unit('\n') || c == unit('\r') {
            line += 1;
            last = Some(i);
        }
        i += 1;
    }
    let column = match last {
        Some(l) => pos - l,
        None => pos + 1,
    };
    format!(" (line {line} column {column})")
}

fn text(s: &[u16]) -> String {
    String::from_utf16_lossy(s)
}

/// V8's "Unexpected token" message, with up to 10 characters of context on each side.
fn unexpected(s: &[u16], pos: usize) -> String {
    let whole = text(s);
    if matches!(
        whole.as_str(),
        "NaN" | "Infinity" | "undefined" | "[object Object]"
    ) {
        return format!("\"{whole}\" is not valid JSON");
    }
    let c = text(&s[pos..pos + 1]);
    const CONTEXT: usize = 10;
    let len = s.len();
    let context = if len <= CONTEXT * 2 + 1 {
        format!("\"{whole}\"")
    } else if pos < CONTEXT {
        format!("\"{}\"...", text(&s[..pos + CONTEXT]))
    } else if pos >= len - CONTEXT {
        format!("...\"{}\"", text(&s[pos - CONTEXT..]))
    } else {
        format!("...\"{}\"...", text(&s[pos - CONTEXT..pos + CONTEXT]))
    };
    format!("Unexpected token '{c}', {context} is not valid JSON")
}

/// `JSON.parse(text)`, or the message of the error it throws.
pub fn parse(source: &str) -> Result<Value, String> {
    let s: Vec<u16> = source.encode_utf16().collect();
    let mut p = Parser { s: &s, i: 0 };
    let result = p.value().and_then(|v| {
        p.space();
        if p.i < s.len() {
            Err(Fail::At(AFTER_JSON, p.i))
        } else {
            Ok(v)
        }
    });
    result.map_err(|f| match f {
        Fail::End => "Unexpected end of JSON input".to_owned(),
        Fail::Token(pos) => unexpected(&s, pos),
        Fail::Number(pos) => format!(
            "Unexpected number in JSON at position {pos}{}",
            location(&s, pos)
        ),
        // V8 says "after JSON at position N", without "in JSON", for text after the value.
        Fail::At(AFTER_JSON, pos) => format!("{AFTER_JSON} at position {pos}{}", location(&s, pos)),
        Fail::At(message, pos) => {
            format!("{message} in JSON at position {pos}{}", location(&s, pos))
        }
    })
}

/// `JSON.stringify(value, null, 2)`.
pub fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_default()
}

/// A string's length as JavaScript counts it (UTF-16 code units).
pub fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// `s.slice(0, n)` in UTF-16 code units.
pub fn js_slice(s: &str, n: usize) -> String {
    let units: Vec<u16> = s.encode_utf16().take(n).collect();
    String::from_utf16_lossy(&units)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_as_javascript() {
        let v = parse(r#"{"b": 1.0, "2": [1.5, -0, 1e2], "a": {"10": true, "1": null}, "b": 3}"#)
            .unwrap();
        assert_eq!(
            serde_json::to_string(&v).unwrap(),
            r#"{"2":[1.5,0,100],"b":3,"a":{"1":null,"10":true}}"#
        );
        assert_eq!(parse(r#""\u00e9\n""#).unwrap(), json!("é\n"));
        assert_eq!(
            pretty(&json!({ "a": [1, {}], "b": [] })),
            "{\n  \"a\": [\n    1,\n    {}\n  ],\n  \"b\": []\n}"
        );
    }

    #[test]
    fn fails_with_v8_messages() {
        let cases = [
            ("", "Unexpected end of JSON input"),
            (" ", "Unexpected end of JSON input"),
            ("x", "Unexpected token 'x', \"x\" is not valid JSON"),
            (
                "{",
                "Expected property name or '}' in JSON at position 1 (line 1 column 2)",
            ),
            (
                "{\"a\"",
                "Expected ':' after property name in JSON at position 4 (line 1 column 5)",
            ),
            ("{\"a\":", "Unexpected end of JSON input"),
            (
                "{\"a\":1",
                "Expected ',' or '}' after property value in JSON at position 6 (line 1 column 7)",
            ),
            (
                "{\"a\":1,}",
                "Expected double-quoted property name in JSON at position 7 (line 1 column 8)",
            ),
            (
                "[1 2]",
                "Expected ',' or ']' after array element in JSON at position 3 (line 1 column 4)",
            ),
            ("[1,]", "Unexpected token ']', \"[1,]\" is not valid JSON"),
            (
                "\"abc",
                "Unterminated string in JSON at position 4 (line 1 column 5)",
            ),
            (
                "\"a\nb\"",
                "Bad control character in string literal in JSON at position 2 (line 1 column 3)",
            ),
            (
                "\"\\x\"",
                "Bad escaped character in JSON at position 2 (line 1 column 3)",
            ),
            (
                "\"\\u12\"",
                "Bad Unicode escape in JSON at position 5 (line 1 column 6)",
            ),
            ("\"\\", "Unexpected end of JSON input"),
            (
                "-",
                "No number after minus sign in JSON at position 1 (line 1 column 2)",
            ),
            (
                "1.",
                "Unterminated fractional number in JSON at position 2 (line 1 column 3)",
            ),
            (
                "[1.5e+]",
                "Exponent part is missing a number in JSON at position 6 (line 1 column 7)",
            ),
            (
                "01",
                "Unexpected number in JSON at position 1 (line 1 column 2)",
            ),
            (
                "1 2",
                "Unexpected non-whitespace character after JSON at position 2 (line 1 column 3)",
            ),
            ("tru", "Unexpected end of JSON input"),
            ("[nul]", "Unexpected token ']', \"[nul]\" is not valid JSON"),
            (
                "[truex]",
                "Expected ',' or ']' after array element in JSON at position 5 (line 1 column 6)",
            ),
            ("NaN", "\"NaN\" is not valid JSON"),
            (
                "abcdefghijklmnopqrstuvwxyz",
                "Unexpected token 'a', \"abcdefghij\"... is not valid JSON",
            ),
            (
                "{\"aaaaaaaaaaaaaaaaaaaaaaaa\": bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb}",
                "Unexpected token 'b', ...\"aaaaaaa\": bbbbbbbbbb\"... is not valid JSON",
            ),
            (
                "[1,2,3,4,5,6,7,8,9,10,11,12,13,14,x]",
                "Unexpected token 'x', ...\",12,13,14,x]\" is not valid JSON",
            ),
            (
                "\r\n{x",
                "Expected property name or '}' in JSON at position 3 (line 2 column 2)",
            ),
            (
                "\r{\"a\":1,}",
                "Expected double-quoted property name in JSON at position 8 (line 2 column 8)",
            ),
            (
                "\n\n{\"a\":1,}",
                "Expected double-quoted property name in JSON at position 9 (line 3 column 8)",
            ),
        ];
        for (input, message) in cases {
            assert_eq!(parse(input).unwrap_err(), message, "{input:?}");
        }
    }
}
