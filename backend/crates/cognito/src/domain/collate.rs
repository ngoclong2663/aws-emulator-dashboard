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
