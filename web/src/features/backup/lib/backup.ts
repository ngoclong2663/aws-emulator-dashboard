import type { TJobKind } from "@/features/backup/types";

export const JOBS_HREF = "/backup";
export const VAULTS_HREF = "/backup/vaults";
export const PLANS_HREF = "/backup/plans";
export const RESOURCES_HREF = "/backup/resources";

export const jobHref = (kind: TJobKind, id: string) => `/backup/job?kind=${kind}&id=${encodeURIComponent(id)}`;
export const vaultHref = (name: string) => `/backup/vault?name=${encodeURIComponent(name)}`;
export const planHref = (id: string) => `/backup/plan?id=${encodeURIComponent(id)}`;

/** The managed policies AWS Backup's role needs. */
export const BACKUP_POLICY = "AWSBackupServiceRolePolicyForBackup";
export const RESTORE_POLICY = "AWSBackupServiceRolePolicyForRestores";
export const policyArn = (name: string) => `arn:aws:iam::aws:policy/service-role/${name}`;

/** The resource types the emulator restores. */
export const RESTORABLE = ["DynamoDB"];

/** The last part of an ARN: a table, bucket, volume or file system name. */
export function nameOfArn(arn: string): string {
  const m = arn.match(/:(?:table|file-system|volume|instance|db|cluster)\/([^/]+)/) ?? arn.match(/^arn:aws[a-z-]*:s3:::([^/]+)/);
  return m ? m[1] : (arn.split(/[:/]/).pop() ?? arn);
}

/** "DynamoDB", "S3", "EBS", "EFS", "EC2", "RDS", … from a resource ARN. */
export function typeOfArn(arn: string): string {
  const service = arn.split(":")[2] ?? "";
  if (service === "dynamodb") return "DynamoDB";
  if (service === "s3") return "S3";
  if (service === "elasticfilesystem") return "EFS";
  if (service === "ec2") return arn.includes(":volume/") ? "EBS" : "EC2";
  if (service === "rds") return "RDS";
  return service.toUpperCase();
}

/** Where a resource's console page is. */
export function resourceHref(arn: string): string | null {
  const type = typeOfArn(arn);
  const name = nameOfArn(arn);
  if (type === "DynamoDB") return `/dynamodb/${encodeURIComponent(name)}`;
  if (type === "S3") return `/s3/${encodeURIComponent(name)}`;
  return null;
}
