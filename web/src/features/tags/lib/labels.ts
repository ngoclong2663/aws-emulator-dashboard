import type { TTaggedResource } from "../types";

/** The console's name for the service an ARN names. */
const SERVICE_LABELS: Record<string, string> = {
  apigateway: "API Gateway",
  autoscaling: "EC2 Auto Scaling",
  cloudfront: "CloudFront",
  cloudtrail: "CloudTrail",
  cloudwatch: "CloudWatch",
  "cognito-idp": "Cognito",
  "cognito-identity": "Cognito",
  dynamodb: "DynamoDB",
  ec2: "EC2",
  backup: "Backup",
  elasticache: "ElastiCache",
  elasticfilesystem: "EFS",
  elasticloadbalancing: "Load balancing",
  events: "EventBridge",
  glue: "Glue",
  athena: "Athena",
  iam: "IAM",
  kinesis: "Kinesis",
  kms: "KMS",
  lambda: "Lambda",
  logs: "CloudWatch Logs",
  rds: "RDS",
  route53: "Route 53",
  s3: "S3",
  secretsmanager: "Secrets Manager",
  sns: "SNS",
  sqs: "SQS",
  ssm: "Parameter Store",
  states: "Step Functions",
};

/** In EC2's ARNs, but shown under VPC in the console. */
const VPC_TYPES = new Set(["vpc", "subnet", "security-group", "route-table", "internet-gateway", "network-acl", "nat-gateway", "natgateway", "vpc-endpoint"]);

export function serviceLabel(r: Pick<TTaggedResource, "service" | "type">): string {
  if (r.service === "ec2" && VPC_TYPES.has(r.type)) return "VPC";
  return SERVICE_LABELS[r.service] ?? r.service;
}

const TYPE_LABELS: Record<string, string> = {
  db: "DB instance",
  cluster: "Cluster",
  replicationgroup: "Replication group",
  serverlesscache: "Serverless cache",
  loadbalancer: "Load balancer",
  targetgroup: "Target group",
  "listener-rule": "Listener rule",
  vpc: "VPC",
  natgateway: "NAT gateway",
  "elastic-ip": "Elastic IP",
  "auto-scaling-group": "Auto Scaling group",
  hostedzone: "Hosted zone",
  api: "HTTP API",
  restapi: "REST API",
  "file-system": "File system",
  stream: "Data stream",
  key: "Key",
  "log-group": "Log group",
  stateMachine: "State machine",
  userpool: "User pool",
  identitypool: "Identity pool",
  trail: "Trail",
};

/** "security-group" → "Security group". */
export function typeLabel(type: string): string {
  const known = TYPE_LABELS[type];
  if (known) return known;
  const words = type.replace(/-/gu, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const enc = encodeURIComponent;

/** A listener's or rule's ARN, as its load balancer's. */
const loadBalancerArn = (arn: string) => {
  const [head, path = ""] = arn.split(/:listener(?:-rule)?\//u);
  return `${head}:loadbalancer/${path.split("/").slice(0, 3).join("/")}`;
};

/** The resource's page in the console, or null when the console has none. */
export function hrefOf(r: Pick<TTaggedResource, "service" | "type" | "id" | "arn" | "vpcId">): string | null {
  const { service, type, id, arn, vpcId } = r;
  switch (`${service}:${type}`) {
    case "s3:bucket":
      return `/s3/${enc(id)}`;
    case "sqs:queue":
      return `/sqs/${enc(id)}`;
    case "dynamodb:table":
      return `/dynamodb/${enc(id)}`;
    case "ec2:instance":
      return `/ec2/instances/${enc(id)}`;
    case "ec2:vpc":
      return `/vpc/${enc(id)}`;
    case "autoscaling:auto-scaling-group":
      return `/ec2/auto-scaling-groups/view?name=${enc(id)}`;
    case "ec2:subnet":
    case "ec2:security-group":
    case "ec2:route-table":
    case "ec2:internet-gateway":
      return vpcId ? `/vpc/${enc(vpcId)}` : null;
    case "elasticloadbalancing:loadbalancer":
      return `/ec2/load-balancers/view?arn=${enc(arn)}`;
    case "elasticloadbalancing:listener":
    case "elasticloadbalancing:listener-rule":
      return `/ec2/load-balancers/view?arn=${enc(loadBalancerArn(arn))}`;
    case "elasticloadbalancing:targetgroup":
      return `/ec2/target-groups/view?arn=${enc(arn)}`;
    case "events:event-bus":
      return `/eventbridge/rules?bus=${enc(id)}`;
    case "events:rule": {
      const [bus, name] = id.includes("/") ? id.split("/") : ["default", id];
      return `/eventbridge/rules/view?bus=${enc(bus)}&name=${enc(name)}`;
    }
    case "lambda:function":
      return `/lambda/functions/view?name=${enc(id)}`;
    case "ssm:parameter":
      return `/ssm/parameter?name=${enc(id)}`;
    case "rds:db":
      return `/rds/databases/instance/${enc(id)}`;
    case "rds:cluster":
      return `/rds/databases/cluster/${enc(id)}`;
    case "elasticache:replicationgroup":
      return `/elasticache/caches/group/${enc(id)}`;
    case "elasticache:cluster":
      return `/elasticache/caches/cluster/${enc(id)}`;
    case "elasticache:serverlesscache":
      return `/elasticache/caches/serverless/${enc(id)}`;
    case "iam:role":
      return `/iam/roles/${enc(id)}`;
    case "iam:user":
      return `/iam/users/${enc(id)}`;
    case "secretsmanager:secret":
      return `/secrets/secret?id=${enc(arn)}`;
    case "sns:topic":
      return `/sns/topic?arn=${enc(arn)}`;
    case "apigateway:api":
      return `/apigateway/http?id=${enc(id)}`;
    case "apigateway:restapi":
      return `/apigateway/rest?id=${enc(id)}`;
    case "glue:database":
      return `/glue#db-${enc(id)}`;
    case "athena:workgroup":
      return "/athena/workgroups";
    case "backup:backup-vault":
      return `/backup/vault?name=${enc(id)}`;
    case "cloudtrail:trail":
      return `/cloudtrail/trail?name=${enc(id)}`;
    case "cognito-idp:userpool":
      return `/cognito/pool?id=${enc(id)}`;
    case "cognito-identity:identitypool":
      return `/cognito/identity-pool?id=${enc(id)}`;
    case "states:stateMachine":
      return `/stepfunctions/machine?arn=${enc(arn)}`;
    case "kinesis:stream":
      return `/kinesis/stream?name=${enc(id)}`;
    case "kms:key":
      return `/kms/key?id=${enc(id)}`;
    case "route53:hostedzone":
      return `/route53/zone?id=${enc(id)}`;
    case "route53:healthcheck":
      return `/route53/health-checks/view?id=${enc(id)}`;
    case "cloudfront:distribution":
      return `/cloudfront/distribution?id=${enc(id)}`;
    case "cloudwatch:alarm":
      return `/cloudwatch/alarm?name=${enc(id)}`;
    case "logs:log-group":
      return `/cloudwatch/log-groups/view?name=${enc(id.replace(/:\*$/u, ""))}`;
    default:
      return null;
  }
}
