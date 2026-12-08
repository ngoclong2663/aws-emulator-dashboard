//! JavaScript's `localeCompare` (ICU's root collation) for the names the console sorts, and
//! `Array.prototype.sort`'s default order.

use std::cmp::Ordering;

/// ICU's root order of the ASCII characters that aren't letters or digits.
const PUNCTUATION: &str = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";

/// The primary weight of a character: case doesn't count, punctuation before digits before
/// letters. Other characters come after, by code point.
fn primary(c: char) -> u32 {
    if let Some(i) = PUNCTUATION.find(c) {
        return 1 + i as u32;
    }
    match c {
        '0'..='9' => 100 + (c as u32 - '0' as u32),
        'a'..='z' => 200 + (c as u32 - 'a' as u32),
        'A'..='Z' => 200 + (c as u32 - 'A' as u32),
        _ => 1_000 + c as u32,
    }
}

/// `a.localeCompare(b)`: letters first case-blind, then lower case before upper case.
pub fn locale_cmp(a: &str, b: &str) -> Ordering {
    a.chars()
        .map(primary)
        .cmp(b.chars().map(primary))
        .then_with(|| {
            a.chars()
                .map(|c| c.is_ascii_uppercase())
                .cmp(b.chars().map(|c| c.is_ascii_uppercase()))
        })
        .then_with(|| js_cmp(a, b))
}

/// `[].sort()` with no comparator: by UTF-16 code units.
pub fn js_cmp(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_as_locale_compare() {
        let mut keys = vec![
            "GET /items/abc",
            "GET /items/{id}",
            "$default",
            "GET /items",
            "ANY /{proxy+}",
            "b",
            "B",
            "a",
            "a-b",
            "a_b",
            "10",
            "9",
        ];
        keys.sort_by(|a, b| locale_cmp(a, b));
        assert_eq!(
            keys,
            vec![
                "$default",
                "10",
                "9",
                "a",
                "a_b",
                "a-b",
                "ANY /{proxy+}",
                "b",
                "B",
                "GET /items",
                "GET /items/{id}",
                "GET /items/abc",
            ]
        );
        assert_eq!(js_cmp("B", "a"), Ordering::Less);
    }
}
