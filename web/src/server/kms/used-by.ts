import "server-only";

import { DescribeTableCommand, paginateListTables } from "@aws-sdk/client-dynamodb";
import { paginateDescribeFileSystems } from "@aws-sdk/client-efs";
import { DescribeStreamSummaryCommand, ListStreamsCommand } from "@aws-sdk/client-kinesis";
import { ListAliasesCommand } from "@aws-sdk/client-kms";
import { paginateDescribeDBClusters, paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { GetBucketEncryptionCommand, ListBucketsCommand } from "@aws-sdk/client-s3";
import { paginateListSecrets } from "@aws-sdk/client-secrets-manager";
import { GetTopicAttributesCommand, ListTopicsCommand } from "@aws-sdk/client-sns";
import { GetQueueAttributesCommand, paginateListQueues } from "@aws-sdk/client-sqs";
import { paginateDescribeParameters } from "@aws-sdk/client-ssm";

import type { TKeyUser, TKeyUsers } from "@/features/kms/types";
import { getClients } from "@/server/emulator/clients";
import { order, pages } from "@/server/events/shared";
import { collect } from "@/server/vpc/shared";

import { describe, kms } from "./keys";

const enc = encodeURIComponent;

/**
 * Every resource whose service reports this key, by ID, ARN, alias name or alias ARN. A resource that names no key but
 * is encrypted uses the service's AWS managed key (aws/s3, aws/secretsmanager, aws/ssm…), as on AWS.
 */
export function keyUsers(id: string): Promise<TKeyUsers> {
  return kms(async () => {
    const clients = await getClients();
    const m = await describe(id);
    const aliases = await pages(async (Marker) => {
      const out = await clients.kms.send(new ListAliasesCommand({ KeyId: m.KeyId, Marker }));
      return { items: out.Aliases, next: out.Truncated ? out.NextMarker : undefined };
    });
    const names = new Set([m.KeyId ?? "", m.Arn ?? "", ...aliases.flatMap((a) => [a.AliasName ?? "", a.AliasArn ?? ""])].filter(Boolean));
    const uses = (value: string | undefined | null) => Boolean(value && names.has(value));
    const users: TKeyUser[] = [];
    const unreadable: string[] = [];
    const add = (service: string, type: string, name: string, href: string | null) => users.push({ service, type, name, href });
    const read = (service: string, work: () => Promise<void>) => work().catch(() => void unreadable.push(service));

    await Promise.all([
      read("S3", async () => {
        const { Buckets } = await clients.s3.send(new ListBucketsCommand({}));
        await Promise.all(
          (Buckets ?? []).map(async ({ Name }) => {
            const rule = await clients.s3
              .send(new GetBucketEncryptionCommand({ Bucket: Name }))
              .then((o) => o.ServerSideEncryptionConfiguration?.Rules?.find((r) => r.ApplyServerSideEncryptionByDefault?.SSEAlgorithm?.startsWith("aws:kms"))?.ApplyServerSideEncryptionByDefault)
              .catch(() => undefined);
            if (rule && uses(rule.KMSMasterKeyID ?? "alias/aws/s3")) add("S3", "Bucket", Name ?? "", `/s3/${enc(Name ?? "")}`);
          }),
        );
      }),
      read("SQS", async () => {
        const urls = await collect(paginateListQueues({ client: clients.sqs }, {}), (p) => p.QueueUrls);
        await Promise.all(
          urls.map(async (QueueUrl) => {
            const { Attributes } = await clients.sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["KmsMasterKeyId"] }));
            const name = QueueUrl.split("/").at(-1) ?? QueueUrl;
            if (uses(Attributes?.KmsMasterKeyId)) add("SQS", "Queue", name, `/sqs/${enc(name)}`);
          }),
        );
      }),
      read("DynamoDB", async () => {
        const tables = await collect(paginateListTables({ client: clients.dynamodb }, {}), (p) => p.TableNames);
        await Promise.all(
          tables.map(async (TableName) => {
            const sse = (await clients.dynamodb.send(new DescribeTableCommand({ TableName }))).Table?.SSEDescription;
            if (sse?.SSEType === "KMS" && uses(sse.KMSMasterKeyArn ?? "alias/aws/dynamodb")) add("DynamoDB", "Table", TableName, `/dynamodb/${enc(TableName)}`);
          }),
        );
      }),
      read("Secrets Manager", async () => {
        const secrets = await collect(paginateListSecrets({ client: clients.secrets }, {}), (p) => p.SecretList);
        for (const s of secrets) if (uses(s.KmsKeyId ?? "alias/aws/secretsmanager")) add("Secrets Manager", "Secret", s.Name ?? "", `/secrets/secret?id=${enc(s.ARN ?? "")}`);
      }),
      read("Parameter Store", async () => {
        const params = await collect(paginateDescribeParameters({ client: clients.ssm }, {}), (p) => p.Parameters);
        for (const p of params) if (p.Type === "SecureString" && uses(p.KeyId ?? "alias/aws/ssm")) add("Parameter Store", "SecureString parameter", p.Name ?? "", `/ssm/parameter?name=${enc(p.Name ?? "")}`);
      }),
      read("RDS", async () => {
        const [instances, clusters] = await Promise.all([collect(paginateDescribeDBInstances({ client: clients.rds }, {}), (p) => p.DBInstances), collect(paginateDescribeDBClusters({ client: clients.rds }, {}), (p) => p.DBClusters)]);
        for (const i of instances) if (i.StorageEncrypted && uses(i.KmsKeyId)) add("RDS", "Database", i.DBInstanceIdentifier ?? "", `/rds/databases/instance/${enc(i.DBInstanceIdentifier ?? "")}`);
        for (const c of clusters) if (c.StorageEncrypted && uses(c.KmsKeyId)) add("RDS", "Cluster", c.DBClusterIdentifier ?? "", `/rds/databases/cluster/${enc(c.DBClusterIdentifier ?? "")}`);
      }),
      read("EFS", async () => {
        const all = await collect(paginateDescribeFileSystems({ client: clients.efs }, {}), (p) => p.FileSystems);
        for (const f of all) if (f.Encrypted && uses(f.KmsKeyId)) add("EFS", "File system", f.Name ? `${f.Name} (${f.FileSystemId})` : (f.FileSystemId ?? ""), null);
      }),
      read("Kinesis", async () => {
        const streams = await pages(async (NextToken) => {
          const out = await clients.kinesis.send(new ListStreamsCommand({ NextToken }));
          return { items: out.StreamSummaries?.map((s) => s.StreamName ?? ""), next: out.HasMoreStreams ? out.NextToken : undefined };
        });
        await Promise.all(
          streams.filter(Boolean).map(async (StreamName) => {
            const s = (await clients.kinesis.send(new DescribeStreamSummaryCommand({ StreamName }))).StreamDescriptionSummary;
            if (s?.EncryptionType === "KMS" && uses(s.KeyId)) add("Kinesis", "Data stream", StreamName, `/kinesis/stream?name=${enc(StreamName)}`);
          }),
        );
      }),
      read("SNS", async () => {
        const topics = await pages(async (NextToken) => {
          const out = await clients.sns.send(new ListTopicsCommand({ NextToken }));
          return { items: out.Topics?.map((t) => t.TopicArn ?? ""), next: out.NextToken };
        });
        await Promise.all(
          topics.filter(Boolean).map(async (TopicArn) => {
            const { Attributes } = await clients.sns.send(new GetTopicAttributesCommand({ TopicArn }));
            if (uses(Attributes?.KmsMasterKeyId)) add("SNS", "Topic", TopicArn.split(":").at(-1) ?? TopicArn, `/sns/topic?arn=${enc(TopicArn)}`);
          }),
        );
      }),
    ]);
    return { users: users.sort((a, b) => order(a.service, b.service) || order(a.type, b.type) || order(a.name, b.name)), unreadable: unreadable.sort(order) };
  });
}
