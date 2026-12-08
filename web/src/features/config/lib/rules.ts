/**
 * Managed rules the console offers, and whether AWS Emulator answers them
 * (measured on 1.0.635: the others stay INSUFFICIENT_DATA whatever the resources look like).
 */
export type TRuleParam = { key: string; label: string; required: boolean; hint: string };

export type TManagedRule = {
  id: string;
  label: string;
  description: string;
  /** The resource types it evaluates; empty for account-level rules. */
  types: string[];
  /** Resource types a user may pick for its scope (REQUIRED_TAGS). */
  scopeChoices?: string[];
  params: TRuleParam[];
  answers: boolean;
};

export const RECORDED_TYPES = ["AWS::S3::Bucket", "AWS::SQS::Queue"] as const;

export const TYPE_LABELS: Record<string, string> = {
  "AWS::S3::Bucket": "S3 bucket",
  "AWS::SQS::Queue": "SQS queue",
  "AWS::EC2::SecurityGroup": "Security group",
  "AWS::EC2::Volume": "EBS volume",
  "AWS::EC2::Instance": "EC2 instance",
  "AWS::DynamoDB::Table": "DynamoDB table",
  "AWS::RDS::DBInstance": "RDS instance",
  "AWS::IAM::Role": "IAM role",
  "AWS::IAM::User": "IAM user",
  "AWS::Lambda::Function": "Lambda function",
  "AWS::CloudTrail::Trail": "CloudTrail trail",
  "AWS::::Account": "Account",
};

export const typeLabel = (type: string) => TYPE_LABELS[type] ?? type.replace(/^AWS::/, "").replace(/::/g, " ");

const tagParams: TRuleParam[] = [
  { key: "tag1Key", label: "Tag key", required: true, hint: "Each resource must have this tag." },
  { key: "tag1Value", label: "Tag value (optional)", required: false, hint: "Empty for any value; several allowed, separated by commas." },
  { key: "tag2Key", label: "Second tag key (optional)", required: false, hint: "" },
  { key: "tag2Value", label: "Second tag value (optional)", required: false, hint: "" },
];

export const MANAGED_RULES: TManagedRule[] = [
  {
    id: "S3_BUCKET_VERSIONING_ENABLED",
    label: "S3 bucket versioning enabled",
    description: "Each bucket keeps old versions of its objects, so a deleted or overwritten object can be brought back.",
    types: ["AWS::S3::Bucket"],
    params: [],
    answers: true,
  },
  {
    id: "S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED",
    label: "S3 bucket default encryption",
    description: "Each bucket encrypts new objects by default (SSE-S3 or SSE-KMS).",
    types: ["AWS::S3::Bucket"],
    params: [],
    answers: true,
  },
  {
    id: "REQUIRED_TAGS",
    label: "Required tags",
    description: "Each resource in scope has the tags you name, with the values you allow.",
    types: ["AWS::S3::Bucket"],
    scopeChoices: ["AWS::S3::Bucket", "AWS::SQS::Queue"],
    params: tagParams,
    answers: true,
  },
  {
    id: "IAM_PASSWORD_POLICY",
    label: "IAM password policy",
    description: "The account's password policy asks for at least 14 characters, upper and lower case, numbers and symbols, no reuse of the last 24, and a change every 90 days (AWS's defaults for this rule).",
    types: [],
    params: [],
    answers: true,
  },
  { id: "INCOMING_SSH_DISABLED", label: "No SSH open to the world", description: "No security group lets 0.0.0.0/0 in on port 22.", types: ["AWS::EC2::SecurityGroup"], params: [], answers: false },
  { id: "S3_BUCKET_PUBLIC_READ_PROHIBITED", label: "S3 bucket not publicly readable", description: "No bucket lets everyone read it.", types: ["AWS::S3::Bucket"], params: [], answers: false },
  { id: "S3_BUCKET_SSL_REQUESTS_ONLY", label: "S3 bucket HTTPS only", description: "Each bucket's policy refuses requests without TLS.", types: ["AWS::S3::Bucket"], params: [], answers: false },
  { id: "S3_BUCKET_LOGGING_ENABLED", label: "S3 bucket access logging", description: "Each bucket logs its requests.", types: ["AWS::S3::Bucket"], params: [], answers: false },
  { id: "ENCRYPTED_VOLUMES", label: "EBS volumes encrypted", description: "Attached EBS volumes are encrypted.", types: ["AWS::EC2::Volume"], params: [], answers: false },
  { id: "DYNAMODB_PITR_ENABLED", label: "DynamoDB point-in-time recovery", description: "Each table has point-in-time recovery on.", types: ["AWS::DynamoDB::Table"], params: [], answers: false },
  { id: "RDS_STORAGE_ENCRYPTED", label: "RDS storage encrypted", description: "Each database encrypts its storage.", types: ["AWS::RDS::DBInstance"], params: [], answers: false },
  { id: "CLOUD_TRAIL_ENABLED", label: "CloudTrail enabled", description: "The account has a trail that logs.", types: [], params: [], answers: false },
  { id: "ROOT_ACCOUNT_MFA_ENABLED", label: "Root user MFA", description: "The root user signs in with MFA.", types: [], params: [], answers: false },
];

export const ruleOf = (id: string) => MANAGED_RULES.find((r) => r.id === id) ?? null;
