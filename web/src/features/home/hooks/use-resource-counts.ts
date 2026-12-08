import { useQueries } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";

import { fetchApis } from "@/features/apigateway/api/apigateway-api";
import { fetchWorkgroups } from "@/features/athena/api/athena-api";
import { athenaKeys } from "@/features/athena/query-keys";
import { apigatewayKeys } from "@/features/apigateway/query-keys";
import { fetchGroups } from "@/features/autoscaling/api/autoscaling-api";
import { fetchVaults } from "@/features/backup/api/backup-api";
import { backupKeys } from "@/features/backup/query-keys";
import { autoscalingKeys } from "@/features/autoscaling/query-keys";
import { fetchDistributions } from "@/features/cloudfront/api/cloudfront-api";
import { fetchAlarms, fetchLogGroups } from "@/features/cloudwatch/api/cloudwatch-api";
import { cloudwatchKeys } from "@/features/cloudwatch/query-keys";
import { cloudfrontKeys } from "@/features/cloudfront/query-keys";
import { fetchTrails } from "@/features/cloudtrail/api/cloudtrail-api";
import { cloudtrailKeys } from "@/features/cloudtrail/query-keys";
import { fetchPools } from "@/features/cognito/api/cognito-api";
import { cognitoKeys } from "@/features/cognito/query-keys";
import { fetchRules as fetchConfigRules } from "@/features/config/api/config-api";
import { configKeys } from "@/features/config/query-keys";
import { fetchTables } from "@/features/dynamodb/api/dynamodb-api";
import { dynamodbKeys } from "@/features/dynamodb/query-keys";
import { fetchInstances } from "@/features/ec2/api/ec2-api";
import { ec2Keys } from "@/features/ec2/query-keys";
import { fetchCaches } from "@/features/elasticache/api/elasticache-api";
import { fetchCatalog } from "@/features/glue/api/glue-api";
import { glueKeys } from "@/features/glue/query-keys";
import { cacheKeys } from "@/features/elasticache/query-keys";
import { fetchLoadBalancers } from "@/features/elb/api/elb-api";
import { elbKeys } from "@/features/elb/query-keys";
import { fetchRules, fetchSchedules } from "@/features/events/api/events-api";
import { eventKeys } from "@/features/events/query-keys";
import { fetchRoles, fetchUsers } from "@/features/iam/api/iam-api";
import { iamKeys } from "@/features/iam/query-keys";
import { fetchStreams } from "@/features/kinesis/api/kinesis-api";
import { kinesisKeys } from "@/features/kinesis/query-keys";
import { fetchKeys } from "@/features/kms/api/kms-api";
import { kmsKeys } from "@/features/kms/query-keys";
import { fetchFunctions } from "@/features/lambda/api/lambda-api";
import { fetchZones } from "@/features/route53/api/route53-api";
import { route53Keys } from "@/features/route53/query-keys";
import { lambdaKeys } from "@/features/lambda/query-keys";
import { fetchDatabases } from "@/features/rds/api/rds-api";
import { rdsKeys } from "@/features/rds/query-keys";
import { fetchBuckets } from "@/features/s3/api/s3-api";
import { s3Keys } from "@/features/s3/query-keys";
import { fetchSecrets } from "@/features/secrets/api/secrets-api";
import { fetchTopics } from "@/features/sns/api/sns-api";
import { snsKeys } from "@/features/sns/query-keys";
import { secretKeys } from "@/features/secrets/query-keys";
import { fetchQueues } from "@/features/sqs/api/sqs-api";
import { sqsKeys } from "@/features/sqs/query-keys";
import { fetchParameters } from "@/features/ssm/api/ssm-api";
import { ssmKeys } from "@/features/ssm/query-keys";
import { fetchMachines } from "@/features/stepfunctions/api/stepfunctions-api";
import { stepfunctionsKeys } from "@/features/stepfunctions/query-keys";
import { fetchVpcs } from "@/features/vpc/api/vpc-api";
import { vpcKeys } from "@/features/vpc/query-keys";
import { ApiClientError } from "@/lib/api-client";
import type { TServiceId } from "@/lib/services";

type TSource = { service: TServiceId; label: string; href: string; queryKey: QueryKey; queryFn: () => Promise<unknown>; select: (data: unknown) => number };

/** Keeps the list's type between its request and its count. */
function source<TData>(service: TServiceId, label: string, href: string, queryKey: QueryKey, queryFn: () => Promise<TData>, count: (data: TData) => number): TSource {
  return { service, label, href, queryKey, queryFn, select: (data) => count(data as TData) };
}

/**
 * The lists the pages show, under the same keys: opening one right after doesn't ask again.
 * The emulator keeps terminated instances until it stops, so they aren't counted.
 */
const SOURCES: TSource[] = [
  source("s3", "Buckets", "/s3", s3Keys.buckets(), fetchBuckets, (d) => d.buckets.length),
  source("backup", "Backup vaults", "/backup/vaults", backupKeys.vaults(), fetchVaults, (d) => d.vaults.length),
  source("ec2", "Instances", "/ec2/instances", ec2Keys.instances(), fetchInstances, (d) => d.instances.filter((i) => i.state !== "terminated").length),
  source("ec2", "Load balancers", "/ec2/load-balancers", elbKeys.loadBalancers(), fetchLoadBalancers, (d) => d.loadBalancers.length),
  source("ec2", "Auto Scaling groups", "/ec2/auto-scaling-groups", autoscalingKeys.groups(), fetchGroups, (d) => d.groups.length),
  source("lambda", "Functions", "/lambda/functions", lambdaKeys.functions(), fetchFunctions, (d) => d.functions.length),
  source("apigateway", "APIs", "/apigateway", apigatewayKeys.apis(), fetchApis, (d) => d.apis.filter((a) => a.kind !== "websocket").length),
  source("stepfunctions", "State machines", "/stepfunctions", stepfunctionsKeys.machines(), fetchMachines, (d) => d.machines.length),
  source("vpc", "VPCs", "/vpc", vpcKeys.list(), fetchVpcs, (d) => d.vpcs.length),
  source("route53", "Hosted zones", "/route53", route53Keys.zones(), fetchZones, (d) => d.zones.length),
  source("cloudfront", "Distributions", "/cloudfront", cloudfrontKeys.distributions(), fetchDistributions, (d) => d.distributions.length),
  source("rds", "Databases", "/rds/databases", rdsKeys.databases(), fetchDatabases, (d) => d.instances.length + d.clusters.length),
  source("elasticache", "Caches", "/elasticache/caches", cacheKeys.caches(), fetchCaches, (d) => d.caches.length),
  source("dynamodb", "Tables", "/dynamodb", dynamodbKeys.tables(), fetchTables, (d) => d.tables.length),
  source("sqs", "Queues", "/sqs", sqsKeys.queues(), fetchQueues, (d) => d.queues.length),
  source("sns", "Topics", "/sns", snsKeys.topics(), fetchTopics, (d) => d.topics.length),
  source("eventbridge", "Event rules", "/eventbridge/rules", eventKeys.rules(), fetchRules, (d) => d.rules.length),
  source("eventbridge", "Schedules", "/eventbridge/schedules", eventKeys.schedules(), fetchSchedules, (d) => d.schedules.length),
  source("kinesis", "Data streams", "/kinesis", kinesisKeys.streams(), fetchStreams, (d) => d.streams.length),
  source("athena", "Workgroups", "/athena/workgroups", athenaKeys.workgroups(), fetchWorkgroups, (d) => d.workgroups.length),
  source("glue", "Catalog tables", "/glue", glueKeys.catalog(), fetchCatalog, (d) => d.databases.reduce((n, db) => n + db.tables.length, 0)),
  source("secrets", "Secrets", "/secrets", secretKeys.list(false), () => fetchSecrets(false), (d) => d.secrets.length),
  source("kms", "Customer managed keys", "/kms", kmsKeys.keys(), fetchKeys, (d) => d.keys.filter((k) => k.manager === "CUSTOMER" && k.state !== "PendingDeletion").length),
  source("ssm", "Parameters", "/ssm", ssmKeys.list(), fetchParameters, (d) => d.parameters.length),
  source("cloudwatch", "Alarms", "/cloudwatch", cloudwatchKeys.alarms(), fetchAlarms, (d) => d.alarms.length),
  source("cloudwatch", "Log groups", "/cloudwatch/log-groups", cloudwatchKeys.groups(), fetchLogGroups, (d) => d.groups.length),
  source("cloudtrail", "Trails", "/cloudtrail/trails", cloudtrailKeys.trails(), fetchTrails, (d) => d.trails.length),
  source("config", "Config rules", "/config", configKeys.rules(), fetchConfigRules, (d) => d.rules.length),
  source("iam", "Users", "/iam/users", iamKeys.users(), fetchUsers, (d) => d.users.length),
  source("iam", "Roles", "/iam/roles", iamKeys.roles(), fetchRoles, (d) => d.roles.length),
  source("cognito", "User pools", "/cognito", cognitoKeys.pools(), fetchPools, (d) => d.pools.length),
];

export function useResourceCounts() {
  const results = useQueries({ queries: SOURCES.map(({ queryKey, queryFn, select }) => ({ queryKey, queryFn, select })) });
  const down = results.find((r) => r.error instanceof ApiClientError && (r.error.status === 503 || r.error.status === 0))?.error ?? null;
  return {
    counts: SOURCES.map(({ service, label, href }, i) => ({ service, label, href, count: results[i].data, failed: results[i].isError })),
    /** The emulator doesn't answer: no count is worth showing. */
    down,
    isFetching: results.some((r) => r.isFetching),
    refetch: () => Promise.all(results.map((r) => r.refetch())),
  };
}
