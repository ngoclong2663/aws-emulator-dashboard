import "server-only";

import { readFile, stat } from "node:fs/promises";
import { Agent } from "node:https";

import { APIGatewayClient } from "@aws-sdk/client-api-gateway";
import { ApiGatewayV2Client } from "@aws-sdk/client-apigatewayv2";
import { AutoScalingClient } from "@aws-sdk/client-auto-scaling";
import { AthenaClient } from "@aws-sdk/client-athena";
import { AwsJson1_1Protocol } from "@aws-sdk/core/protocols";
import { BackupClient } from "@aws-sdk/client-backup";
import { CloudTrailClient } from "@aws-sdk/client-cloudtrail";
import { CloudFrontClient } from "@aws-sdk/client-cloudfront";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { CognitoIdentityClient } from "@aws-sdk/client-cognito-identity";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { ConfigServiceClient } from "@aws-sdk/client-config-service";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { EC2Client } from "@aws-sdk/client-ec2";
import { ElasticLoadBalancingV2Client } from "@aws-sdk/client-elastic-load-balancing-v2";
import { EFSClient } from "@aws-sdk/client-efs";
import { GlueClient } from "@aws-sdk/client-glue";
import { ElastiCacheClient } from "@aws-sdk/client-elasticache";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { IAMClient } from "@aws-sdk/client-iam";
import { KinesisClient } from "@aws-sdk/client-kinesis";
import { KMSClient } from "@aws-sdk/client-kms";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { RDSClient } from "@aws-sdk/client-rds";
import { Route53Client } from "@aws-sdk/client-route-53";
import { S3Client } from "@aws-sdk/client-s3";
import { ResourceGroupsTaggingAPIClient } from "@aws-sdk/client-resource-groups-tagging-api";
import { SchedulerClient } from "@aws-sdk/client-scheduler";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { SFNClient } from "@aws-sdk/client-sfn";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import { SSMClient } from "@aws-sdk/client-ssm";
import { STSClient } from "@aws-sdk/client-sts";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import { ApiError } from "@/server/http/api-error";

import { getEmulatorConfig, type TEmulatorConfig } from "./config";

type TClients = {
  stamp: string;
  config: TEmulatorConfig;
  s3: S3Client;
  sts: STSClient;
  dynamodb: DynamoDBClient;
  iam: IAMClient;
  sqs: SQSClient;
  ssm: SSMClient;
  secrets: SecretsManagerClient;
  ec2: EC2Client;
  elb: ElasticLoadBalancingV2Client;
  rds: RDSClient;
  efs: EFSClient;
  autoscaling: AutoScalingClient;
  sns: SNSClient;
  cloudfront: CloudFrontClient;
  route53: Route53Client;
  apigateway: ApiGatewayV2Client;
  restapi: APIGatewayClient;
  kinesis: KinesisClient;
  kms: KMSClient;
  sfn: SFNClient;
  cognito: CognitoIdentityProviderClient;
  identity: CognitoIdentityClient;
  cloudtrail: CloudTrailClient;
  configservice: ConfigServiceClient;
  athena: AthenaClient;
  glue: GlueClient;
  backup: BackupClient;
  elasticache: ElastiCacheClient;
  eventbridge: EventBridgeClient;
  scheduler: SchedulerClient;
  cloudwatch: CloudWatchClient;
  lambda: LambdaClient;
  logs: CloudWatchLogsClient;
  tagging: ResourceGroupsTaggingAPIClient;
  ca: Buffer;
};

/** Bump when the set of clients changes, so a hot-reloaded dev server rebuilds them. */
const CLIENTS_VERSION = 17;

// Survives hot reloads in `next dev`.
const store = globalThis as typeof globalThis & { __emulatorClients?: TClients };

function readIniValue(ini: string, key: string): string | undefined {
  const match = ini.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`, "m"));
  return match?.[1];
}

function notRunning(config: TEmulatorConfig): ApiError {
  return new ApiError(503, "EMULATOR_NOT_RUNNING", "AWS Emulator is not running", {
    endpoint: config.endpoint,
    filesDir: config.filesDir,
  });
}

/**
 * Returns SDK clients for the running emulator.
 *
 * The emulator writes new access keys and a new certificate on every start, so the
 * clients are rebuilt whenever those files change. Never falls back to the default
 * credential chain: that could silently pick up real AWS credentials.
 */
export async function getClients(): Promise<TClients> {
  const config = getEmulatorConfig();

  let stamp: string;
  try {
    const [cred, ca] = await Promise.all([stat(config.credentialsFile), stat(config.caFile)]);
    stamp = `${CLIENTS_VERSION}|${config.endpoint}|${cred.mtimeMs}|${ca.mtimeMs}`;
  } catch {
    throw notRunning(config);
  }

  const cached = store.__emulatorClients;
  if (cached?.stamp === stamp) return cached;

  const [ini, ca] = await Promise.all([
    readFile(config.credentialsFile, "utf8"),
    readFile(config.caFile),
  ]).catch(() => {
    throw notRunning(config);
  });

  const accessKeyId = readIniValue(ini, "aws_access_key_id");
  const secretAccessKey = readIniValue(ini, "aws_secret_access_key");
  if (!accessKeyId || !secretAccessKey) {
    throw new ApiError(503, "EMULATOR_CREDENTIALS_INVALID", "The emulator credentials file is malformed", {
      file: config.credentialsFile,
    });
  }

  const requestHandler = new NodeHttpHandler({
    httpsAgent: new Agent({ ca, keepAlive: true }),
    connectionTimeout: 2_000,
    requestTimeout: 60_000,
  });
  const base = {
    region: config.region,
    endpoint: config.endpoint,
    credentials: { accessKeyId, secretAccessKey },
    requestHandler,
    maxAttempts: 1,
  };

  // An older cache (before a client was added) may lack some clients.
  for (const client of [cached?.s3, cached?.sts, cached?.dynamodb, cached?.iam, cached?.sqs, cached?.ssm, cached?.secrets, cached?.ec2, cached?.elb, cached?.rds, cached?.efs, cached?.elasticache, cached?.eventbridge, cached?.scheduler, cached?.cloudwatch, cached?.lambda, cached?.logs, cached?.tagging, cached?.autoscaling, cached?.sns, cached?.cloudfront, cached?.route53, cached?.apigateway, cached?.restapi, cached?.kinesis, cached?.kms, cached?.sfn, cached?.cognito, cached?.identity, cached?.cloudtrail, cached?.configservice, cached?.athena, cached?.glue, cached?.backup]) client?.destroy();

  const clients: TClients = {
    stamp,
    config,
    ca,
    s3: new S3Client({ ...base, forcePathStyle: true }),
    sts: new STSClient(base),
    dynamodb: new DynamoDBClient(base),
    // IAM is global: always signed for us-east-1.
    iam: new IAMClient({ ...base, region: "us-east-1" }),
    sqs: new SQSClient(base),
    ssm: new SSMClient(base),
    secrets: new SecretsManagerClient(base),
    ec2: new EC2Client(base),
    elb: new ElasticLoadBalancingV2Client(base),
    rds: new RDSClient(base),
    efs: new EFSClient(base),
    elasticache: new ElastiCacheClient(base),
    eventbridge: new EventBridgeClient(base),
    scheduler: new SchedulerClient(base),
    cloudwatch: new CloudWatchClient(base),
    lambda: new LambdaClient(base),
    logs: new CloudWatchLogsClient(base),
    tagging: new ResourceGroupsTaggingAPIClient(base),
    autoscaling: new AutoScalingClient(base),
    sns: new SNSClient(base),
    // Global services: their API lives in us-east-1 whatever the emulator's region.
    cloudfront: new CloudFrontClient({ ...base, region: "us-east-1" }),
    route53: new Route53Client({ ...base, region: "us-east-1" }),
    apigateway: new ApiGatewayV2Client(base),
    restapi: new APIGatewayClient(base),
    kinesis: new KinesisClient(base),
    kms: new KMSClient(base),
    // StartSyncExecution and TestState would go to "sync-127.0.0.1" without this.
    sfn: new SFNClient({ ...base, disableHostPrefix: true }),
    cognito: new CognitoIdentityProviderClient(base),
    identity: new CognitoIdentityClient(base),
    cloudtrail: new CloudTrailClient(base),
    configservice: new ConfigServiceClient(base),
    // Athena's SDK sends REST-JSON since 2026; the emulator answers only JSON 1.1 (X-Amz-Target).
    athena: new AthenaClient({ ...base, protocol: AwsJson1_1Protocol }),
    glue: new GlueClient(base),
    backup: new BackupClient(base),
  };
  store.__emulatorClients = clients;
  return clients;
}
