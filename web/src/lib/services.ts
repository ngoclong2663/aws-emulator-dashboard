import {
  BlocksIcon,
  ChartLineIcon,
  ClipboardCheckIcon,
  CylinderIcon,
  DatabaseIcon,
  DraftingCompassIcon,
  FootprintsIcon,
  GlobeIcon,
  GraduationCapIcon,
  ActivityIcon,
  ArchiveRestoreIcon,
  KeyRoundIcon,
  LibraryBigIcon,
  LockKeyholeIcon,
  type LucideIcon,
  MegaphoneIcon,
  MemoryStickIcon,
  NetworkIcon,
  ServerIcon,
  SearchCodeIcon,
  SignpostIcon,
  SlidersHorizontalIcon,
  SquareFunctionIcon,
  Table2Icon,
  TagsIcon,
  UserRoundKeyIcon,
  UsersIcon,
  WaypointsIcon,
  WebhookIcon,
  WorkflowIcon,
} from "lucide-react";

export const SERVICE_IDS = ["s3", "ec2", "lambda", "apigateway", "stepfunctions", "vpc", "route53", "cloudfront", "rds", "elasticache", "dynamodb", "backup", "sqs", "sns", "eventbridge", "kinesis", "athena", "glue", "secrets", "kms", "ssm", "cloudwatch", "cloudtrail", "config", "iam", "cognito", "resources", "designer", "course"] as const;
export type TServiceId = (typeof SERVICE_IDS)[number];

export type TServiceCategory = "Compute" | "Storage" | "Database" | "Networking" | "Application integration" | "Analytics" | "Security and identity" | "Management";

type TServiceLink = { label: string; href: string };

export type TService = {
  id: TServiceId;
  /** Short, as in the favorites bar. */
  name: string;
  /** As in the side navigation and the breadcrumbs. */
  title: string;
  description: string;
  category: TServiceCategory;
  icon: LucideIcon;
  /** Where the service opens. */
  href: string;
  /** Its own side navigation. */
  sections: { title?: string; links: TServiceLink[] }[];
  /** Other words people search for. */
  keywords: string;
};

/** Every service of the console. The side navigation, favorites, search and home page all read this. */
export const SERVICES: Record<TServiceId, TService> = {
  s3: {
    id: "s3",
    name: "S3",
    title: "Amazon S3",
    description: "Buckets and the objects in them",
    category: "Storage",
    icon: CylinderIcon,
    href: "/s3",
    sections: [{ links: [{ label: "Buckets", href: "/s3" }] }],
    keywords: "simple storage service object file upload",
  },
  backup: {
    id: "backup",
    name: "Backup",
    title: "AWS Backup",
    description: "Back up and restore DynamoDB tables; vaults, Vault Lock and plans",
    category: "Storage",
    icon: ArchiveRestoreIcon,
    href: "/backup",
    sections: [
      {
        links: [
          { label: "Jobs", href: "/backup" },
          { label: "Protected resources", href: "/backup/resources" },
          { label: "Backup vaults", href: "/backup/vaults" },
          { label: "Backup plans", href: "/backup/plans" },
        ],
      },
    ],
    keywords: "aws backup restore recovery point vault lock compliance governance plan rule schedule selection disaster recovery dr rpo rto dynamodb copy cross-region",
  },
  ec2: {
    id: "ec2",
    name: "EC2",
    title: "EC2",
    description: "Instances, Auto Scaling groups, key pairs and load balancers",
    category: "Compute",
    icon: ServerIcon,
    href: "/ec2/instances",
    sections: [
      {
        title: "Instances",
        links: [
          { label: "Instances", href: "/ec2/instances" },
          { label: "Launch templates", href: "/ec2/launch-templates" },
        ],
      },
      { title: "Network and security", links: [{ label: "Key pairs", href: "/ec2/key-pairs" }] },
      {
        title: "Load balancing",
        links: [
          { label: "Load balancers", href: "/ec2/load-balancers" },
          { label: "Target groups", href: "/ec2/target-groups" },
        ],
      },
      { title: "Auto Scaling", links: [{ label: "Auto Scaling groups", href: "/ec2/auto-scaling-groups" }] },
    ],
    keywords: "elastic compute cloud virtual machine server elb alb nlb ssh auto scaling group asg scaling policy lifecycle hook",
  },
  vpc: {
    id: "vpc",
    name: "VPC",
    title: "VPC",
    description: "Networks, subnets, routes and security groups",
    category: "Networking",
    icon: NetworkIcon,
    href: "/vpc",
    sections: [{ links: [{ label: "Your VPCs", href: "/vpc" }] }],
    keywords: "virtual private cloud network subnet route table security group gateway",
  },
  route53: {
    id: "route53",
    name: "Route 53",
    title: "Route 53",
    description: "DNS zones, records, routing policies and health checks",
    category: "Networking",
    icon: SignpostIcon,
    href: "/route53",
    sections: [
      {
        links: [
          { label: "Hosted zones", href: "/route53" },
          { label: "Health checks", href: "/route53/health-checks" },
        ],
      },
    ],
    keywords: "route 53 route53 dns domain hosted zone record alias cname weighted failover latency geolocation multivalue health check",
  },
  cloudfront: {
    id: "cloudfront",
    name: "CloudFront",
    title: "Amazon CloudFront",
    description: "Distributions: origins, cache behaviours, edge functions and geo restriction",
    category: "Networking",
    icon: GlobeIcon,
    href: "/cloudfront",
    sections: [{ links: [{ label: "Distributions", href: "/cloudfront" }] }],
    keywords: "cloudfront cdn distribution edge cache origin oac invalidation signed url function geo restriction",
  },
  rds: {
    id: "rds",
    name: "Aurora and RDS",
    title: "Aurora and RDS",
    description: "PostgreSQL, MySQL and MariaDB databases",
    category: "Database",
    icon: DatabaseIcon,
    href: "/rds/databases",
    sections: [
      {
        links: [
          { label: "Databases", href: "/rds/databases" },
          { label: "Snapshots", href: "/rds/snapshots" },
          { label: "Subnet groups", href: "/rds/subnet-groups" },
          { label: "Parameter groups", href: "/rds/parameter-groups" },
        ],
      },
    ],
    keywords: "relational database service postgres postgresql mysql mariadb sql",
  },
  elasticache: {
    id: "elasticache",
    name: "ElastiCache",
    title: "ElastiCache",
    description: "Valkey, Redis and Memcached caches",
    category: "Database",
    icon: MemoryStickIcon,
    href: "/elasticache/caches",
    sections: [
      {
        links: [
          { label: "Caches", href: "/elasticache/caches" },
          { label: "Snapshots", href: "/elasticache/snapshots" },
          { label: "Subnet groups", href: "/elasticache/subnet-groups" },
          { label: "Parameter groups", href: "/elasticache/parameter-groups" },
          { label: "Users", href: "/elasticache/users" },
        ],
      },
    ],
    keywords: "valkey redis memcached cache",
  },
  dynamodb: {
    id: "dynamodb",
    name: "DynamoDB",
    title: "Amazon DynamoDB",
    description: "Tables, items and PartiQL",
    category: "Database",
    icon: Table2Icon,
    href: "/dynamodb",
    sections: [
      {
        links: [
          { label: "Tables", href: "/dynamodb" },
          { label: "PartiQL editor", href: "/partiql" },
        ],
      },
    ],
    keywords: "nosql key value sql query",
  },
  sqs: {
    id: "sqs",
    name: "Simple Queue Service",
    title: "Amazon SQS",
    description: "Queues and their messages",
    category: "Application integration",
    icon: BlocksIcon,
    href: "/sqs",
    sections: [{ links: [{ label: "Queues", href: "/sqs" }] }],
    keywords: "sqs message fifo dead letter",
  },
  sns: {
    id: "sns",
    name: "Simple Notification Service",
    title: "Amazon SNS",
    description: "Topics, subscriptions, and why a message didn't arrive",
    category: "Application integration",
    icon: MegaphoneIcon,
    href: "/sns",
    sections: [
      {
        links: [
          { label: "Topics", href: "/sns" },
          { label: "Publish message", href: "/sns/publish" },
        ],
      },
    ],
    keywords: "sns notification topic subscription publish fan-out fanout pub sub filter policy",
  },
  kinesis: {
    id: "kinesis",
    name: "Kinesis Data Streams",
    title: "Amazon Kinesis Data Streams",
    description: "Streams, shards, and records you can replay",
    category: "Analytics",
    icon: ActivityIcon,
    href: "/kinesis",
    sections: [{ links: [{ label: "Data streams", href: "/kinesis" }] }],
    keywords: "kinesis stream shard record partition key replay sequence clickstream",
  },
  athena: {
    id: "athena",
    name: "Athena",
    title: "Amazon Athena",
    description: "SQL on files in S3: what each query scanned, what it would cost, and why it failed",
    category: "Analytics",
    icon: SearchCodeIcon,
    href: "/athena",
    sections: [
      {
        links: [
          { label: "Query editor", href: "/athena" },
          { label: "Recent queries", href: "/athena/history" },
          { label: "Saved queries", href: "/athena/saved" },
          { label: "Workgroups", href: "/athena/workgroups" },
        ],
      },
    ],
    keywords: "athena sql query s3 data lake presto trino scan cost bytes scanned partition parquet csv ctas unload workgroup output location msck repair",
  },
  glue: {
    id: "glue",
    name: "Glue Data Catalog",
    title: "AWS Glue Data Catalog",
    description: "Databases and tables over S3 files: format, columns, partitions and files",
    category: "Analytics",
    icon: LibraryBigIcon,
    href: "/glue",
    sections: [{ links: [{ label: "Databases and tables", href: "/glue" }] }],
    keywords: "glue data catalog database table schema serde partition hive metastore crawler parquet csv json location data lake",
  },
  kms: {
    id: "kms",
    name: "Key Management Service",
    title: "AWS KMS",
    description: "Encryption keys: encrypt, rotate, disable, and what uses them",
    category: "Security and identity",
    icon: LockKeyholeIcon,
    href: "/kms",
    sections: [
      {
        links: [
          { label: "Customer managed keys", href: "/kms" },
          { label: "AWS managed keys", href: "/kms?managed=aws" },
        ],
      },
    ],
    keywords: "kms key encryption encrypt decrypt rotation cmk alias envelope data key sse",
  },
  lambda: {
    id: "lambda",
    name: "Lambda",
    title: "AWS Lambda",
    description: "Functions, their triggers and their logs",
    category: "Compute",
    icon: SquareFunctionIcon,
    href: "/lambda/functions",
    sections: [{ links: [{ label: "Functions", href: "/lambda/functions" }] }],
    keywords: "function serverless zip deploy invoke handler node python",
  },
  apigateway: {
    id: "apigateway",
    name: "API Gateway",
    title: "API Gateway",
    description: "HTTP and REST APIs: send a request and see what decided the answer; routes, authorizers, stages, keys and usage plans",
    category: "Application integration",
    icon: WebhookIcon,
    href: "/apigateway",
    sections: [
      { links: [{ label: "APIs", href: "/apigateway" }] },
      {
        title: "REST APIs",
        links: [
          { label: "API keys", href: "/apigateway/api-keys" },
          { label: "Usage plans", href: "/apigateway/usage-plans" },
        ],
      },
    ],
    keywords: "api gateway apigateway http rest endpoint route integration lambda proxy authorizer jwt cognito cors stage deployment throttling 429 api key usage plan quota execute-api",
  },
  stepfunctions: {
    id: "stepfunctions",
    name: "Step Functions",
    title: "Step Functions",
    description: "State machines: run one and follow each step, see why an execution failed or what it waits for, and answer a task token",
    category: "Application integration",
    icon: WorkflowIcon,
    href: "/stepfunctions",
    sections: [{ links: [{ label: "State machines", href: "/stepfunctions" }] }],
    keywords: "step functions stepfunctions sfn state machine workflow execution standard express task retry catch choice parallel map wait task token callback waitfortasktoken redrive amazon states language asl",
  },
  eventbridge: {
    id: "eventbridge",
    name: "EventBridge",
    title: "EventBridge",
    description: "Event buses, rules and schedules",
    category: "Application integration",
    icon: WaypointsIcon,
    href: "/eventbridge/rules",
    sections: [
      {
        title: "Buses",
        links: [
          { label: "Rules", href: "/eventbridge/rules" },
          { label: "Event buses", href: "/eventbridge/buses" },
          { label: "Archives", href: "/eventbridge/archives" },
          { label: "Send event", href: "/eventbridge/send" },
        ],
      },
      { title: "Scheduler", links: [{ label: "Schedules", href: "/eventbridge/schedules" }] },
    ],
    keywords: "events event bus rule schedule scheduler cron cloudwatch events",
  },
  secrets: {
    id: "secrets",
    name: "Secrets Manager",
    title: "Secrets Manager",
    description: "Passwords and other secrets, with versions",
    category: "Security and identity",
    icon: KeyRoundIcon,
    href: "/secrets",
    sections: [{ links: [{ label: "Secrets", href: "/secrets" }] }],
    keywords: "password credential",
  },
  cloudwatch: {
    id: "cloudwatch",
    name: "CloudWatch",
    title: "CloudWatch",
    description: "Metrics, alarms and their notifications, logs and Logs Insights",
    category: "Management",
    icon: ChartLineIcon,
    href: "/cloudwatch",
    sections: [
      {
        links: [
          { label: "Alarms", href: "/cloudwatch" },
          { label: "Metrics", href: "/cloudwatch/metrics" },
          { label: "Dashboards", href: "/cloudwatch/dashboards" },
        ],
      },
      {
        title: "Logs",
        links: [
          { label: "Log groups", href: "/cloudwatch/log-groups" },
          { label: "Logs Insights", href: "/cloudwatch/insights" },
        ],
      },
    ],
    keywords: "cloudwatch monitoring metrics alarm alarms composite threshold missing data notification logs log group metric filter retention insights dashboard",
  },
  cloudtrail: {
    id: "cloudtrail",
    name: "CloudTrail",
    title: "CloudTrail",
    description: "Every API call, who made it and whether it was refused; trails that deliver them to S3",
    category: "Management",
    icon: FootprintsIcon,
    href: "/cloudtrail",
    sections: [
      {
        links: [
          { label: "Event history", href: "/cloudtrail" },
          { label: "Trails", href: "/cloudtrail/trails" },
        ],
      },
    ],
    keywords: "cloudtrail audit api call event history who did trail log files bucket policy management event data event access denied lookup",
  },
  config: {
    id: "config",
    name: "Config",
    title: "AWS Config",
    description: "Rules and compliance, and each recorded resource's history",
    category: "Management",
    icon: ClipboardCheckIcon,
    href: "/config",
    sections: [
      {
        links: [
          { label: "Rules", href: "/config" },
          { label: "Resources", href: "/config/resources" },
          { label: "Settings", href: "/config/settings" },
        ],
      },
    ],
    keywords: "aws config compliance compliant non-compliant rule managed rule recorder delivery channel configuration history audit governance versioning encryption required tags",
  },
  ssm: {
    id: "ssm",
    name: "Parameter Store",
    title: "Parameter Store",
    description: "App configuration by path (Systems Manager)",
    category: "Management",
    icon: SlidersHorizontalIcon,
    href: "/ssm",
    sections: [{ links: [{ label: "Parameters", href: "/ssm" }] }],
    keywords: "ssm systems manager config env configuration",
  },
  iam: {
    id: "iam",
    name: "IAM",
    title: "IAM",
    description: "Users, groups, roles and policies",
    category: "Security and identity",
    icon: UsersIcon,
    href: "/iam/users",
    sections: [
      {
        title: "Access management",
        links: [
          { label: "User groups", href: "/iam/groups" },
          { label: "Users", href: "/iam/users" },
          { label: "Roles", href: "/iam/roles" },
          { label: "Policies", href: "/iam/policies" },
        ],
      },
    ],
    keywords: "identity access management permission access key",
  },
  cognito: {
    id: "cognito",
    name: "Cognito",
    title: "Cognito",
    description: "User pools and identity pools: sign a user in and read their tokens, get AWS credentials for them, and see why either is refused",
    category: "Security and identity",
    icon: UserRoundKeyIcon,
    href: "/cognito",
    sections: [
      {
        links: [
          { label: "User pools", href: "/cognito" },
          { label: "Identity pools", href: "/cognito/identity-pools" },
        ],
      },
    ],
    keywords: "cognito user pool identity pool sign in sign up login jwt token id token access token refresh app client group trigger domain oauth resource server scope federated credentials authenticated role",
  },
  resources: {
    id: "resources",
    name: "Resources by tag",
    title: "Resources by tag",
    description: "Every resource with a tag, across services",
    category: "Management",
    icon: TagsIcon,
    href: "/resources",
    sections: [{ links: [{ label: "Resources by tag", href: "/resources" }] }],
    keywords: "tag tags project environment terraform stack default_tags resource groups tag editor",
  },
  designer: {
    id: "designer",
    name: "Architecture designer",
    title: "Architecture designer",
    description: "Pick services, see the diagram, get Terraform",
    category: "Management",
    icon: DraftingCompassIcon,
    href: "/designer",
    sections: [{ links: [{ label: "Designs", href: "/designer" }] }],
    keywords: "design architecture diagram drawio solution architect terraform cost plan",
  },
  course: {
    id: "course",
    name: "Course",
    title: "Architecture course",
    description: "Prepare for the Solutions Architect – Associate exam",
    category: "Management",
    icon: GraduationCapIcon,
    href: "/course",
    sections: [
      {
        links: [
          { label: "Units", href: "/course" },
          { label: "Practice exams", href: "/course/exam" },
          { label: "Missed questions", href: "/course/missed" },
          { label: "Practical exam", href: "/course/practical" },
        ],
      },
    ],
    keywords: "course learn study exam certification saa-c03 solutions architect associate quiz practice lesson",
  },
};

export const SERVICE_LIST: TService[] = SERVICE_IDS.map((id) => SERVICES[id]);

const CATEGORIES: TServiceCategory[] = ["Compute", "Storage", "Database", "Networking", "Application integration", "Analytics", "Security and identity", "Management"];

export const SERVICES_BY_CATEGORY = CATEGORIES.map((category) => ({ category, services: SERVICE_LIST.filter((s) => s.category === category) }));
