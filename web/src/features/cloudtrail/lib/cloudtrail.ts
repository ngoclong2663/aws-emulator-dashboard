export const EVENTS_HREF = "/cloudtrail";
export const TRAILS_HREF = "/cloudtrail/trails";
export const eventHref = (id: string) => `/cloudtrail/event?id=${encodeURIComponent(id)}`;
export const trailHref = (name: string) => `/cloudtrail/trail?name=${encodeURIComponent(name)}`;
export const bucketHref = (bucket: string) => `/s3/${encodeURIComponent(bucket)}`;

export const READ_ONLY_LABELS = { false: "Writes", true: "Reads", all: "Reads and writes" } as const;
export const READ_WRITE_LABELS = { All: "Reads and writes", WriteOnly: "Writes only", ReadOnly: "Reads only" } as const;

/** Services the filter offers, by their event source's short name. */
export const SERVICE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "Any service" },
  { value: "s3", label: "S3" },
  { value: "sqs", label: "SQS" },
  { value: "sns", label: "SNS" },
  { value: "dynamodb", label: "DynamoDB" },
  { value: "lambda", label: "Lambda" },
  { value: "iam", label: "IAM" },
  { value: "sts", label: "STS" },
  { value: "ec2", label: "EC2" },
  { value: "events", label: "EventBridge" },
  { value: "states", label: "Step Functions" },
  { value: "kms", label: "KMS" },
  { value: "secretsmanager", label: "Secrets Manager" },
  { value: "ssm", label: "Systems Manager" },
  { value: "cloudtrail", label: "CloudTrail" },
  { value: "config", label: "Config" },
];
