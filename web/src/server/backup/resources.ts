import "server-only";

import { ListTablesCommand, ListTagsOfResourceCommand, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { DescribeVolumesCommand } from "@aws-sdk/client-ec2";
import { DescribeFileSystemsCommand } from "@aws-sdk/client-efs";
import { GetBucketTaggingCommand, ListBucketsCommand } from "@aws-sdk/client-s3";

import { RESTORABLE } from "@/features/backup/lib/backup";
import type { TResource } from "@/features/backup/types";
import { accountId } from "@/server/cloudtrail/shared";
import { getClients } from "@/server/emulator/clients";

const tagsOf = (list: { Key?: string; Value?: string }[] | undefined) => Object.fromEntries((list ?? []).map((t) => [t.Key ?? "", t.Value ?? ""]));

const resource = (arn: string, type: string, name: string, tags: Record<string, string>): TResource => ({ arn, type, name, tags, restorable: RESTORABLE.includes(type) });

/**
 * The resources AWS Backup can protect, read from their own services: the emulator's
 * ListProtectedResources is NotImplemented. DynamoDB tables, S3 buckets, EBS volumes, EFS file systems.
 */
export async function listResources(): Promise<TResource[]> {
  const { dynamodb, s3, ec2, efs } = await getClients();
  const out: TResource[] = [];
  const tables = await (async () => {
    const names: string[] = [];
    let ExclusiveStartTableName: string | undefined;
    do {
      const page = await dynamodb.send(new ListTablesCommand({ ExclusiveStartTableName }));
      names.push(...(page.TableNames ?? []));
      ExclusiveStartTableName = page.LastEvaluatedTableName;
    } while (ExclusiveStartTableName);
    return names;
  })().catch(() => [] as string[]);
  for (const name of tables) {
    const arn = (await dynamodb.send(new DescribeTableCommand({ TableName: name })).catch(() => null))?.Table?.TableArn;
    if (!arn) continue;
    const tags = (await dynamodb.send(new ListTagsOfResourceCommand({ ResourceArn: arn })).catch(() => null))?.Tags;
    out.push(resource(arn, "DynamoDB", name, tagsOf(tags)));
  }
  const buckets = (await s3.send(new ListBucketsCommand({})).catch(() => null))?.Buckets ?? [];
  for (const b of buckets) {
    const name = b.Name ?? "";
    const tags = (await s3.send(new GetBucketTaggingCommand({ Bucket: name })).catch(() => null))?.TagSet;
    out.push(resource(`arn:aws:s3:::${name}`, "S3", name, tagsOf(tags)));
  }
  const volumes = (await ec2.send(new DescribeVolumesCommand({})).catch(() => null))?.Volumes ?? [];
  const region = volumes.length ? (await ec2.config.region()) || "us-east-1" : "";
  const account = volumes.length ? await accountId() : "";
  for (const v of volumes) {
    const tags = tagsOf(v.Tags);
    out.push(resource(`arn:aws:ec2:${region}:${account}:volume/${v.VolumeId}`, "EBS", tags.Name || v.VolumeId || "", tags));
  }
  const systems = (await efs.send(new DescribeFileSystemsCommand({})).catch(() => null))?.FileSystems ?? [];
  for (const f of systems) {
    const tags = tagsOf(f.Tags);
    out.push(resource(f.FileSystemArn ?? "", "EFS", f.Name || f.FileSystemId || "", tags));
  }
  return out;
}
