//! IPv4 CIDR arithmetic. Mirrors `web/src/features/vpc/cidr.ts`.

use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cidr {
    base: u32,
    pub prefix: u32,
}

impl Cidr {
    /// Host bits are cleared, as the emulator does (10.0.0.5/16 is 10.0.0.0/16).
    pub fn parse(text: &str) -> Option<Self> {
        let (address, prefix) = text.split_once('/')?;
        let digits = |s: &str, max: usize| {
            (1..=max).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
        };
        if !digits(prefix, 2) {
            return None;
        }
        let prefix: u32 = prefix.parse().ok().filter(|p| *p <= 32)?;
        let octets: Vec<&str> = address.split('.').collect();
        if octets.len() != 4 || !octets.iter().all(|o| digits(o, 3)) {
            return None;
        }
        let mut base = 0u32;
        for octet in octets {
            base = base << 8 | u32::from(octet.parse::<u8>().ok()?);
        }
        let mask = u32::MAX.checked_shl(32 - prefix).unwrap_or(0);
        Some(Self {
            base: base & mask,
            prefix,
        })
    }

    /// The first `count` equal parts, `extra_bits` smaller.
    pub fn split(self, extra_bits: u32, count: u32) -> Vec<Cidr> {
        let prefix = self.prefix + extra_bits;
        (0..count)
            .map(|i| Cidr {
                base: self.base + (i << (32 - prefix)),
                prefix,
            })
            .collect()
    }
}

impl fmt::Display for Cidr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let [a, b, c, d] = self.base.to_be_bytes();
        write!(f, "{a}.{b}.{c}.{d}/{}", self.prefix)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(input: &str) -> Option<String> {
        Cidr::parse(input).map(|c| c.to_string())
    }

    #[test]
    fn parses_and_clears_host_bits() {
        assert_eq!(text("10.0.0.5/16").as_deref(), Some("10.0.0.0/16"));
        assert_eq!(text("0.0.0.0/0").as_deref(), Some("0.0.0.0/0"));
        assert_eq!(
            text("255.255.255.255/32").as_deref(),
            Some("255.255.255.255/32")
        );
    }

    #[test]
    fn rejects_malformed() {
        for bad in [
            "",
            "x",
            "10.0.0.0",
            "300.0.0.0/16",
            "10.0.0/16",
            "10.0.0.0/33",
            "10.0.0.0/",
            "10.0.0.0/+1",
            "+1.0.0.0/8",
            "10.0.0.0.0/8",
            "10.0.0.0/016",
        ] {
            assert_eq!(text(bad), None, "{bad}");
        }
    }

    #[test]
    fn splits_into_sixteenths() {
        let parts: Vec<String> = Cidr::parse("10.20.0.0/16")
            .unwrap()
            .split(4, 6)
            .iter()
            .map(ToString::to_string)
            .collect();
        assert_eq!(
            parts,
            [
                "10.20.0.0/20",
                "10.20.16.0/20",
                "10.20.32.0/20",
                "10.20.48.0/20",
                "10.20.64.0/20",
                "10.20.80.0/20"
            ]
        );
        let last = Cidr::parse("192.168.1.0/24").unwrap().split(4, 6);
        assert_eq!(last[5].to_string(), "192.168.1.80/28");
    }
}
