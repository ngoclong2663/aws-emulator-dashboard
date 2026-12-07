//! Where a viewer can be, for working out a geolocation or latency answer: the country, its
//! continent (Route 53's codes) and the AWS Region nearest to it. A short list on purpose; a
//! record for another country still matches by code. The same as
//! `web/src/features/route53/lib/viewers.ts`.

pub struct ViewerPlace {
    pub country: &'static str,
    pub name: &'static str,
    pub continent: &'static str,
    pub region: &'static str,
}

const fn v(
    country: &'static str,
    name: &'static str,
    continent: &'static str,
    region: &'static str,
) -> ViewerPlace {
    ViewerPlace {
        country,
        name,
        continent,
        region,
    }
}

pub const VIEWERS: &[ViewerPlace] = &[
    v("US", "United States", "NA", "us-east-1"),
    v("CA", "Canada", "NA", "ca-central-1"),
    v("MX", "Mexico", "NA", "mx-central-1"),
    v("BR", "Brazil", "SA", "sa-east-1"),
    v("AR", "Argentina", "SA", "sa-east-1"),
    v("GB", "United Kingdom", "EU", "eu-west-2"),
    v("IE", "Ireland", "EU", "eu-west-1"),
    v("FR", "France", "EU", "eu-west-3"),
    v("DE", "Germany", "EU", "eu-central-1"),
    v("IT", "Italy", "EU", "eu-south-1"),
    v("ES", "Spain", "EU", "eu-south-2"),
    v("SE", "Sweden", "EU", "eu-north-1"),
    v("ZA", "South Africa", "AF", "af-south-1"),
    v("AE", "United Arab Emirates", "AS", "me-central-1"),
    v("IN", "India", "AS", "ap-south-1"),
    v("SG", "Singapore", "AS", "ap-southeast-1"),
    v("VN", "Vietnam", "AS", "ap-southeast-1"),
    v("JP", "Japan", "AS", "ap-northeast-1"),
    v("KR", "South Korea", "AS", "ap-northeast-2"),
    v("AU", "Australia", "OC", "ap-southeast-2"),
    v("NZ", "New Zealand", "OC", "ap-southeast-2"),
];

pub fn viewer_of(country: Option<&str>) -> Option<&'static ViewerPlace> {
    let country = country?;
    VIEWERS.iter().find(|v| v.country == country)
}

/// The continents whose Regions start with these prefixes: a rough "nearest" when no record has
/// the viewer's own Region.
const REGION_CONTINENT: &[(&str, &str)] = &[
    ("us", "NA"),
    ("ca", "NA"),
    ("mx", "NA"),
    ("sa", "SA"),
    ("eu", "EU"),
    ("af", "AF"),
    ("me", "AS"),
    ("il", "AS"),
    ("ap", "AS"),
];

pub fn continent_of_region(region: &str) -> Option<&'static str> {
    if region.starts_with("ap-southeast-2") || region.starts_with("ap-southeast-4") {
        return Some("OC");
    }
    let prefix = region.split('-').next().unwrap_or_default();
    REGION_CONTINENT
        .iter()
        .find(|(p, _)| *p == prefix)
        .map(|(_, c)| *c)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_viewers() {
        assert_eq!(viewer_of(Some("DE")).map(|v| v.continent), Some("EU"));
        assert!(viewer_of(Some("XX")).is_none());
        assert!(viewer_of(None).is_none());
        assert_eq!(continent_of_region("ap-southeast-2"), Some("OC"));
        assert_eq!(continent_of_region("ap-southeast-1"), Some("AS"));
        assert_eq!(continent_of_region("il-central-1"), Some("AS"));
        assert_eq!(continent_of_region("cn-north-1"), None);
    }
}
