//! Pure rules, the same as in `web/src/features/elasticache` and `web/src/server/elasticache`.

fn is_name(text: &str, max: usize, extra: &str) -> bool {
    (1..=max).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_alphabetic())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

pub fn is_cache_id(text: &str) -> bool {
    is_name(text, 50, "-")
}

/// Parameter groups also have dots ("default.valkey8.cluster.on").
pub fn is_parameter_group(text: &str) -> bool {
    is_name(text, 255, "-.")
}

pub fn is_vpc_id(text: &str) -> bool {
    text.strip_prefix("vpc-").is_some_and(|hex| {
        (8..=17).contains(&hex.len())
            && hex
                .chars()
                .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
    })
}

/// Memcached, and caches beyond the emulator's port range, get an AWS-like name that nothing
/// answers (measured).
pub fn is_served(address: &str) -> bool {
    !address.ends_with(".amazonaws.com")
}

/// An inbound rule lets a client in on the default port, 6379.
pub fn opens_port(protocol: &str, from: i32, to: i32) -> bool {
    protocol == "-1" || (protocol == "tcp" && (from..=to).contains(&6379))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_names() {
        for good in ["a", "my-cache-0001-001", &"a".repeat(50)] {
            assert!(is_cache_id(good), "{good}");
        }
        for bad in ["", "1a", "a b", "a.b", "a/b", "é", &"a".repeat(51)] {
            assert!(!is_cache_id(bad), "{bad}");
        }
        assert!(is_parameter_group("default.valkey8.cluster.on"));
        assert!(!is_parameter_group("a/b"));
        assert!(is_vpc_id("vpc-00000000000000799"));
        assert!(!is_vpc_id("vpc-x"));
    }

    #[test]
    fn knows_what_answers() {
        assert!(is_served("127.0.157.71"));
        assert!(!is_served("mem.00000e.cfg.us-east-1.cache.amazonaws.com"));
        assert!(opens_port("-1", -1, -1));
        assert!(opens_port("tcp", 6379, 6379));
        assert!(opens_port("tcp", 6000, 8000));
        assert!(!opens_port("tcp", 7000, 7001));
        assert!(!opens_port("udp", 6379, 6379));
    }
}
