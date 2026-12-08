//! `web/src/features/config/lib/rules.ts`: the managed rules the console offers, and whether AWS
//! Emulator answers them (measured on 1.0.635: the others stay INSUFFICIENT_DATA whatever the
//! resources look like).

pub struct RuleParam {
    pub key: &'static str,
    pub label: &'static str,
    pub required: bool,
}

pub struct ManagedRule {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// The resource types it evaluates; empty for account-level rules.
    pub types: &'static [&'static str],
    /// Resource types a user may pick for its scope (REQUIRED_TAGS).
    pub scope_choices: Option<&'static [&'static str]>,
    pub params: &'static [RuleParam],
    pub answers: bool,
}

pub const RECORDED_TYPES: &[&str] = &["AWS::S3::Bucket", "AWS::SQS::Queue"];

const TYPE_LABELS: &[(&str, &str)] = &[
    ("AWS::S3::Bucket", "S3 bucket"),
    ("AWS::SQS::Queue", "SQS queue"),
    ("AWS::EC2::SecurityGroup", "Security group"),
    ("AWS::EC2::Volume", "EBS volume"),
    ("AWS::EC2::Instance", "EC2 instance"),
    ("AWS::DynamoDB::Table", "DynamoDB table"),
    ("AWS::RDS::DBInstance", "RDS instance"),
    ("AWS::IAM::Role", "IAM role"),
    ("AWS::IAM::User", "IAM user"),
    ("AWS::Lambda::Function", "Lambda function"),
    ("AWS::CloudTrail::Trail", "CloudTrail trail"),
    ("AWS::::Account", "Account"),
];

/// `typeLabel`: "AWS::S3::Bucket" → "S3 bucket"; others lose "AWS::" and their colons.
pub fn type_label(kind: &str) -> String {
    TYPE_LABELS.iter().find(|(k, _)| *k == kind).map_or_else(
        || {
            kind.strip_prefix("AWS::")
                .unwrap_or(kind)
                .replace("::", " ")
        },
        |(_, v)| (*v).to_owned(),
    )
}

const TAG_PARAMS: &[RuleParam] = &[
    RuleParam {
        key: "tag1Key",
        label: "Tag key",
        required: true,
    },
    RuleParam {
        key: "tag1Value",
        label: "Tag value (optional)",
        required: false,
    },
    RuleParam {
        key: "tag2Key",
        label: "Second tag key (optional)",
        required: false,
    },
    RuleParam {
        key: "tag2Value",
        label: "Second tag value (optional)",
        required: false,
    },
];

const fn rule(
    id: &'static str,
    label: &'static str,
    description: &'static str,
    types: &'static [&'static str],
    answers: bool,
) -> ManagedRule {
    ManagedRule {
        id,
        label,
        description,
        types,
        scope_choices: None,
        params: &[],
        answers,
    }
}

const BUCKET: &[&str] = &["AWS::S3::Bucket"];

pub const MANAGED_RULES: &[ManagedRule] = &[
    rule(
        "S3_BUCKET_VERSIONING_ENABLED",
        "S3 bucket versioning enabled",
        "Each bucket keeps old versions of its objects, so a deleted or overwritten object can be brought back.",
        BUCKET,
        true,
    ),
    rule(
        "S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED",
        "S3 bucket default encryption",
        "Each bucket encrypts new objects by default (SSE-S3 or SSE-KMS).",
        BUCKET,
        true,
    ),
    ManagedRule {
        id: "REQUIRED_TAGS",
        label: "Required tags",
        description: "Each resource in scope has the tags you name, with the values you allow.",
        types: BUCKET,
        scope_choices: Some(&["AWS::S3::Bucket", "AWS::SQS::Queue"]),
        params: TAG_PARAMS,
        answers: true,
    },
    rule(
        "IAM_PASSWORD_POLICY",
        "IAM password policy",
        "The account's password policy asks for at least 14 characters, upper and lower case, numbers and symbols, no reuse of the last 24, and a change every 90 days (AWS's defaults for this rule).",
        &[],
        true,
    ),
    rule(
        "INCOMING_SSH_DISABLED",
        "No SSH open to the world",
        "No security group lets 0.0.0.0/0 in on port 22.",
        &["AWS::EC2::SecurityGroup"],
        false,
    ),
    rule(
        "S3_BUCKET_PUBLIC_READ_PROHIBITED",
        "S3 bucket not publicly readable",
        "No bucket lets everyone read it.",
        BUCKET,
        false,
    ),
    rule(
        "S3_BUCKET_SSL_REQUESTS_ONLY",
        "S3 bucket HTTPS only",
        "Each bucket's policy refuses requests without TLS.",
        BUCKET,
        false,
    ),
    rule(
        "S3_BUCKET_LOGGING_ENABLED",
        "S3 bucket access logging",
        "Each bucket logs its requests.",
        BUCKET,
        false,
    ),
    rule(
        "ENCRYPTED_VOLUMES",
        "EBS volumes encrypted",
        "Attached EBS volumes are encrypted.",
        &["AWS::EC2::Volume"],
        false,
    ),
    rule(
        "DYNAMODB_PITR_ENABLED",
        "DynamoDB point-in-time recovery",
        "Each table has point-in-time recovery on.",
        &["AWS::DynamoDB::Table"],
        false,
    ),
    rule(
        "RDS_STORAGE_ENCRYPTED",
        "RDS storage encrypted",
        "Each database encrypts its storage.",
        &["AWS::RDS::DBInstance"],
        false,
    ),
    rule(
        "CLOUD_TRAIL_ENABLED",
        "CloudTrail enabled",
        "The account has a trail that logs.",
        &[],
        false,
    ),
    rule(
        "ROOT_ACCOUNT_MFA_ENABLED",
        "Root user MFA",
        "The root user signs in with MFA.",
        &[],
        false,
    ),
];

/// `ruleOf`.
pub fn rule_of(id: &str) -> Option<&'static ManagedRule> {
    MANAGED_RULES.iter().find(|r| r.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_types_and_finds_rules() {
        assert_eq!(type_label("AWS::S3::Bucket"), "S3 bucket");
        assert_eq!(type_label("AWS::EFS::FileSystem"), "EFS FileSystem");
        assert_eq!(type_label("Custom::X"), "Custom::X".replace("::", " "));
        assert!(rule_of("REQUIRED_TAGS").is_some_and(|r| r.params.len() == 4));
        assert!(rule_of("NOPE").is_none());
        assert_eq!(MANAGED_RULES.len(), 13);
    }
}
