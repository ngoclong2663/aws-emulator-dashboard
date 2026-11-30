//! Pure EC2 rules, unit tested.

use super::{Image, InstanceType, Launch};

/// Common families; the emulator knows more than 1,400 types.
pub const FAMILIES: [&str; 9] = ["t3", "t3a", "t4g", "m6i", "m7g", "c6i", "c7g", "r6i", "r7g"];
/// The AWS limit on user data, before Base64.
pub const MAX_USER_DATA_BYTES: usize = 16384;

/// A field at fault and what to tell the user.
pub type FieldError = (&'static str, String);

fn lower_alnum(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase())
}

/// `prefix` is the part before the dash: i, ami, subnet, sg, lt.
pub fn is_id(prefix: &str, id: &str) -> bool {
    id.strip_prefix(prefix)
        .and_then(|rest| rest.strip_prefix('-'))
        .is_some_and(lower_alnum)
}

pub fn is_type_name(name: &str) -> bool {
    let part = |p: &str| {
        !p.is_empty()
            && p.bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase() || b == b'-')
    };
    name.split_once('.')
        .is_some_and(|(family, size)| part(family) && part(size))
}

fn error(field: &'static str, message: &str) -> FieldError {
    (field, message.to_owned())
}

/// What can be checked without asking EC2.
pub fn validate_launch(launch: &Launch) -> Result<(), FieldError> {
    if !is_id("ami", &launch.image_id) {
        return Err(error("imageId", "Choose an image"));
    }
    if !is_type_name(&launch.instance_type) {
        return Err(error("instanceType", "Choose an instance type"));
    }
    if !is_id("subnet", &launch.subnet_id) {
        return Err(error("subnetId", "Choose a subnet"));
    }
    if launch.group_ids.len() > 16 {
        return Err(error("groupIds", "At most 16 security groups"));
    }
    if launch.group_ids.iter().any(|g| !is_id("sg", g)) {
        return Err(error("groupIds", "Choose a security group"));
    }
    if launch
        .volume_size
        .is_some_and(|s| !(1..=16384).contains(&s))
    {
        return Err(error("volumeSize", "Size: 1–16384 GiB"));
    }
    if launch.user_data.len() > MAX_USER_DATA_BYTES {
        return Err(error("userData", "User data can be at most 16 KB"));
    }
    Ok(())
}

/// The emulator launches types of another architecture (measured), which AWS refuses.
pub fn check_architecture(
    supported: &[String],
    architecture: &str,
    what: &str,
) -> Result<(), FieldError> {
    if architecture.is_empty() || supported.iter().any(|s| s == architecture) {
        return Ok(());
    }
    Err((
        "instanceType",
        format!(
            "This type runs {} images, and {what} is {architecture}",
            supported.join(" or ")
        ),
    ))
}

/// The emulator launches root volumes smaller than the image (measured), which AWS refuses.
pub fn check_volume(image: &Image, size: Option<i32>) -> Result<(), FieldError> {
    match size {
        Some(size) if size < image.root_volume_size => Err((
            "volumeSize",
            format!("The image needs at least {} GiB", image.root_volume_size),
        )),
        _ => Ok(()),
    }
}

pub fn validate_key_name(name: &str) -> Result<(), &'static str> {
    if name.is_empty() {
        return Err("Enter a name");
    }
    if name.len() > 255 {
        return Err("At most 255 characters");
    }
    if !name.bytes().all(|b| (0x20..=0x7e).contains(&b)) {
        return Err("Use ASCII characters only");
    }
    Ok(())
}

pub fn matches_search(image: &Image, search: &str) -> bool {
    let needle = search.trim().to_lowercase();
    needle.is_empty()
        || format!(
            "{} {} {}",
            image.id,
            image.name,
            image.description.as_deref().unwrap_or("")
        )
        .to_lowercase()
        .contains(&needle)
}

/// By family in the order of [`FAMILIES`], then by size.
pub fn sort_types(types: &mut [InstanceType]) {
    let family = |name: &str| {
        let prefix = name.split('.').next().unwrap_or("");
        FAMILIES.iter().position(|f| *f == prefix)
    };
    types.sort_by(|a, b| {
        (family(&a.name), a.vcpus, a.memory_mib, &a.name).cmp(&(
            family(&b.name),
            b.vcpus,
            b.memory_mib,
            &b.name,
        ))
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::PublicIp;

    fn launch() -> Launch {
        Launch {
            name: "web".into(),
            image_id: "ami-1".into(),
            instance_type: "t3.micro".into(),
            key_name: String::new(),
            subnet_id: "subnet-1".into(),
            group_ids: vec!["sg-1".into()],
            public_ip: PublicIp::Subnet,
            volume_size: None,
            user_data: String::new(),
            count: 1,
        }
    }

    fn image() -> Image {
        Image {
            id: "ami-1".into(),
            name: "al2023".into(),
            description: Some("Amazon Linux".into()),
            architecture: "x86_64".into(),
            root_volume_size: 8,
            root_device: "/dev/xvda".into(),
        }
    }

    #[test]
    fn checks_launch_fields() {
        let field = |change: fn(&mut Launch)| {
            let mut l = launch();
            change(&mut l);
            validate_launch(&l).err().map(|e| e.0)
        };
        assert_eq!(field(|_| {}), None);
        assert_eq!(field(|l| l.image_id = "x".into()), Some("imageId"));
        assert_eq!(
            field(|l| l.instance_type = "t3".into()),
            Some("instanceType")
        );
        assert_eq!(field(|l| l.subnet_id.clear()), Some("subnetId"));
        assert_eq!(field(|l| l.group_ids = vec!["x".into()]), Some("groupIds"));
        assert_eq!(field(|l| l.volume_size = Some(0)), Some("volumeSize"));
        assert_eq!(field(|l| l.user_data = "é".repeat(8193)), Some("userData"));
    }

    #[test]
    fn refuses_what_aws_refuses() {
        let x86 = vec!["x86_64".to_owned()];
        assert!(check_architecture(&x86, "x86_64", "the image").is_ok());
        assert!(check_architecture(&x86, "arm64", "the image").is_err());
        assert!(check_volume(&image(), None).is_ok());
        assert!(check_volume(&image(), Some(8)).is_ok());
        assert!(check_volume(&image(), Some(7)).is_err());
    }

    #[test]
    fn checks_ids_and_types() {
        assert!(is_id("i", "i-01acd14f68598a5c9"));
        assert!(!is_id("i", "i-"));
        assert!(!is_id("i", "id-1"));
        for ok in ["t3.micro", "u-6tb1.112xlarge", "m7i-flex.large"] {
            assert!(is_type_name(ok), "{ok}");
        }
        for bad in ["t3", "t3.", ".micro", "t3.mi cro", "T3.micro"] {
            assert!(!is_type_name(bad), "{bad}");
        }
    }

    #[test]
    fn checks_key_names() {
        assert!(validate_key_name("my key/1").is_ok());
        for bad in ["", "é", "a\tb"] {
            assert!(validate_key_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn searches_images() {
        assert!(matches_search(&image(), " AL2023 "));
        assert!(matches_search(&image(), "amazon linux"));
        assert!(!matches_search(&image(), "ubuntu"));
    }

    #[test]
    fn sorts_types_by_family_then_size() {
        let t = |name: &str, vcpus, memory_mib| InstanceType {
            name: name.into(),
            vcpus,
            memory_mib,
            architectures: vec![],
        };
        let mut types = vec![
            t("m6i.large", 2, 8192),
            t("t3.large", 2, 8192),
            t("t3.nano", 2, 512),
            t("t3a.nano", 2, 512),
        ];
        sort_types(&mut types);
        let names: Vec<&str> = types.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["t3.nano", "t3.large", "t3a.nano", "m6i.large"]);
    }
}
