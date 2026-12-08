//! JavaScript's number and string formatting, for the texts the console writes: `toFixed`,
//! `toPrecision`, `toLocaleString("en-US")` of a whole number, `Number(text)`, and JSON numbers as
//! `JSON.stringify` writes them.

use serde_json::Value;
use shared::zod::js_trim;

/// The exact decimal expansion of a finite, non-negative number: (integer digits, fraction digits).
fn exact(x: f64) -> (String, String) {
    let s = format!("{:.1100}", x.abs());
    let (int, frac) = s.split_once('.').unwrap_or((&s, ""));
    (int.to_owned(), frac.trim_end_matches('0').to_owned())
}

/// Adds one to a string of decimal digits ("199" is "200", "99" is "100").
fn increment(digits: &str) -> String {
    let mut out = digits.as_bytes().to_vec();
    let mut i = out.len();
    loop {
        if i == 0 {
            out.insert(0, b'1');
            break;
        }
        i -= 1;
        if out[i] == b'9' {
            out[i] = b'0';
        } else {
            out[i] += 1;
            break;
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

/// `x.toFixed(digits)`: the exact value rounded half up (a tie takes the larger), away from zero
/// for a negative number.
pub fn to_fixed(x: f64, digits: usize) -> String {
    if !x.is_finite() {
        return if x.is_nan() {
            "NaN".into()
        } else if x > 0.0 {
            "Infinity".into()
        } else {
            "-Infinity".into()
        };
    }
    let (int, frac) = exact(x);
    let mut frac = format!("{frac:0<width$}", width = digits + 1);
    let up = frac.as_bytes()[digits] >= b'5';
    frac.truncate(digits);
    let kept = format!("{int}{frac}");
    let rounded = if up { increment(&kept) } else { kept };
    let split = rounded.len() - digits;
    let sign = if x < 0.0 && rounded.bytes().any(|b| b != b'0') {
        "-"
    } else {
        ""
    };
    if digits == 0 {
        format!("{sign}{rounded}")
    } else {
        format!("{sign}{}.{}", &rounded[..split], &rounded[split..])
    }
}

/// `x.toPrecision(precision)` of a finite number.
pub fn to_precision(x: f64, precision: usize) -> String {
    let p = precision.max(1);
    if x == 0.0 || !x.is_finite() {
        return if x == 0.0 {
            if p == 1 {
                "0".into()
            } else {
                format!("0.{}", "0".repeat(p - 1))
            }
        } else {
            to_fixed(x, 0)
        };
    }
    let sign = if x < 0.0 { "-" } else { "" };
    let (int, frac) = exact(x);
    let all = format!("{int}{frac}");
    let first = all.find(|c| c != '0').unwrap_or(0);
    // The exponent of the first significant digit.
    let mut e = int.len() as i64 - 1 - first as i64;
    let significant = format!("{:0<width$}", &all[first..], width = p + 1);
    let up = significant.as_bytes()[p] >= b'5';
    let mut m = significant[..p].to_owned();
    if up {
        m = increment(&m);
        if m.len() > p {
            m.truncate(p);
            e += 1;
        }
    }
    let body = if e < -6 || e >= p as i64 {
        let (a, b) = m.split_at(1);
        let mantissa = if b.is_empty() {
            a.to_owned()
        } else {
            format!("{a}.{b}")
        };
        format!("{mantissa}e{}{}", if e < 0 { "-" } else { "+" }, e.abs())
    } else if e == p as i64 - 1 {
        m
    } else if e >= 0 {
        let at = e as usize + 1;
        format!("{}.{}", &m[..at], &m[at..])
    } else {
        format!("0.{}{m}", "0".repeat((-(e + 1)) as usize))
    };
    format!("{sign}{body}")
}

/// `n.toLocaleString("en-US")` of a whole number: thousands grouped with commas.
pub fn grouped(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}

/// A number as `JSON.stringify` writes it: a whole number without a fraction.
pub fn json_number(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9_007_199_254_740_992.0 {
        Value::from(x as i64)
    } else {
        serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number)
    }
}

/// `text.slice(0, n)`: the first `n` UTF-16 code units (a character cut in two is left out).
pub fn slice_utf16(text: &str, n: usize) -> &str {
    let mut units = 0;
    for (i, c) in text.char_indices() {
        units += c.len_utf16();
        if units > n {
            return &text[..i];
        }
    }
    text
}

/// `Number(text)`: NaN for what isn't a number.
pub fn number_of(text: &str) -> f64 {
    let t = js_trim(text);
    if t.is_empty() {
        return 0.0;
    }
    match t {
        "Infinity" | "+Infinity" => return f64::INFINITY,
        "-Infinity" => return f64::NEG_INFINITY,
        _ => {}
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(rest) = t.strip_prefix(prefix) {
            return u64::from_str_radix(rest, radix).map_or(f64::NAN, |v| v as f64);
        }
    }
    let plain = t
        .trim_start_matches(['+', '-'])
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '+' | '-'));
    if !plain {
        return f64::NAN;
    }
    t.parse::<f64>().unwrap_or(f64::NAN)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_as_javascript() {
        assert_eq!(to_fixed(1.25, 1), "1.3");
        assert_eq!(to_fixed(0.05, 1), "0.1");
        assert_eq!(to_fixed(1.005, 2), "1.00");
        assert_eq!(to_fixed(0.0, 1), "0.0");
        assert_eq!(to_fixed(9.96, 1), "10.0");
        assert_eq!(to_fixed(-1.25, 1), "-1.3");
        assert_eq!(to_fixed(105.6, 1), "105.6");
        assert_eq!(to_precision(4.76837158203125e-5, 2), "0.000048");
        assert_eq!(to_precision(0.0095, 2), "0.0095");
        assert_eq!(to_precision(0.00999, 2), "0.010");
        assert_eq!(to_precision(1.5e-7, 2), "1.5e-7");
        assert_eq!(to_precision(123.0, 2), "1.2e+2");
        assert_eq!(to_precision(1.0, 2), "1.0");
        assert_eq!(grouped(1_234_567), "1,234,567");
        assert_eq!(grouped(999), "999");
        assert_eq!(json_number(0.0), Value::from(0));
        assert_eq!(slice_utf16("a😀b", 2), "a");
        assert_eq!(number_of(" 1 "), 1.0);
        assert_eq!(number_of(""), 0.0);
        assert!(number_of("abc").is_nan());
        assert_eq!(number_of("0x10"), 16.0);
    }
}
