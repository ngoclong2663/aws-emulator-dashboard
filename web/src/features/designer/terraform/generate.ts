/**
 * A design as Terraform: the files of a folder that `make tf-apply TF_DIR=design-<name>` applies to
 * the emulator, or to an AWS account with TARGET=aws. Same skeleton as infra/terraform-example (the
 * provider points at the emulator only when target is emulator), and the same resources as the
 * diagram (to-diagram.ts) and the cost (to-cost.ts) of the design.
 */
import { designJson } from "../lib/design-file";
import { HAS_ADDRESS } from "../lib/fields";
import { KIND_INFO, type TComponent, type TDesign } from "../model/design";
import { busRuleName, hasSecurityGroup, needsVpc } from "../model/to-diagram";
import { attr, block, comment, hcl, heredoc, ident, list, object, str, type THclItem } from "./hcl";

export type TTerraformFile = { name: string; text: string };

/** A resource or data source: its type, its Terraform name, and how other blocks refer to it. */
type TRef = { type: string; name: string; ref: string; data: boolean };

/** Graviton instance types run the arm64 AMI. */
const isArm = (instanceType: string) => /^(t4g|m7g)\./u.test(instanceType);

const SERVICES = ["ec2", "s3", "iam", "sts", "sqs", "ssm", "dynamodb", "elbv2", "rds", "elasticache", "events", "lambda", "secretsmanager"];
/** Endpoints only a design with these kinds needs: older designs keep the same provider block. */
const MORE_SERVICES: [TComponent["kind"], string][] = [
  ["group", "autoscaling"],
  ["topic", "sns"],
  ["cdn", "cloudfront"],
  ["dns", "route53"],
  ["api", "apigatewayv2"],
  ["efs", "efs"],
  ["stream", "kinesis"],
  ["key", "kms"],
];
/** CloudFront's managed policies (the same IDs in every account). */
const CACHING_OPTIMIZED = "658327ea-f89d-4fab-a63d-7e88639e58f6";
const CACHING_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad";
const ALL_VIEWER = "216adef6-5c7f-47e4-b989-5492eafa07d3";
const AMI_PARAMETER = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default";
const ALL_OUT = [attr("from_port", "0"), attr("to_port", "0"), attr("protocol", str("-1")), attr("cidr_blocks", list([str("0.0.0.0/0")]))];

const NODE_CODE = `// Placeholder: replace it with your code. An ALB target answers with statusCode and body.
export const handler = async (event) => {
  console.log(JSON.stringify(event));
  return { statusCode: 200, body: "ok" };
};`;
const PYTHON_CODE = `# Placeholder: replace it with your code. An ALB target answers with statusCode and body.
import json


def handler(event, context):
    print(json.dumps(event))
    return {"statusCode": 200, "body": "ok"}`;

/** Unique Terraform names per type: a component named like a fixed block gets "_2". */
function namer() {
  const taken = new Map<string, Set<string>>();
  const take = (data: boolean, type: string, want: string): TRef => {
    const key = `${data ? "data." : ""}${type}`;
    const names = taken.get(key) ?? new Set<string>();
    taken.set(key, names);
    const base = ident(want);
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base}_${n}`;
    names.add(name);
    return { type, name, ref: `${key}.${name}`, data };
  };
  return { res: (type: string, want: string) => take(false, type, want), data: (type: string, want: string) => take(true, type, want) };
}

const resource = (r: TRef, body: THclItem[]) => block(r.data ? "data" : "resource", [r.type, r.name], body);

/** The folder's files, for a design without errors (checkDesign). */
export function designToTerraform(design: TDesign): TTerraformFile[] {
  const d = design.name;
  const { res, data } = namer();
  const byId = new Map(design.components.map((c) => [c.id, c]));
  const out = (c: TComponent) => design.connections.filter((k) => k.from === c.id).flatMap((k) => (byId.has(k.to) ? [byId.get(k.to) as TComponent] : []));
  const into = (c: TComponent) => design.connections.filter((k) => k.to === c.id).flatMap((k) => (byId.has(k.from) ? [byId.get(k.from) as TComponent] : []));
  const of = <K extends TComponent["kind"]>(kind: K) => design.components.filter((c): c is Extract<TComponent, { kind: K }> => c.kind === kind);

  const vpc = design.components.some(needsVpc);
  const instances = of("instance");
  const groups = of("group");
  const functions = of("function");
  /** What boots from an AMI: instances, and groups' launch templates. */
  const machines = [...instances, ...groups];

  // The fixed blocks take their names first.
  const me = data("aws_caller_identity", "me");
  const zones = data("aws_availability_zones", "zones");
  const amiX86 = data("aws_ssm_parameter", "al2023");
  const amiArm = data("aws_ssm_parameter", "al2023_arm64");
  const lambdaAssume = data("aws_iam_policy_document", "lambda_assume");
  const ec2Assume = data("aws_iam_policy_document", "ec2_assume");
  const net = {
    vpc: res("aws_vpc", "main"),
    publicSubnet: res("aws_subnet", "public"),
    privateSubnet: res("aws_subnet", "private"),
    igw: res("aws_internet_gateway", "main"),
    routes: res("aws_route_table", "public"),
    routesOf: res("aws_route_table_association", "public"),
  };
  const publicSubnets = `${net.publicSubnet.ref}[*].id`;
  const privateSubnets = `${net.privateSubnet.ref}[*].id`;

  // Each component's own resource, and what others refer to.
  const MAIN_TYPE: Record<TComponent["kind"], string> = {
    instance: "aws_instance",
    balancer: "aws_lb",
    database: "aws_db_instance",
    cache: "aws_elasticache_replication_group",
    bucket: "aws_s3_bucket",
    table: "aws_dynamodb_table",
    queue: "aws_sqs_queue",
    function: "aws_lambda_function",
    bus: "aws_cloudwatch_event_bus",
    parameter: "aws_ssm_parameter",
    secret: "aws_secretsmanager_secret",
    group: "aws_autoscaling_group",
    topic: "aws_sns_topic",
    nat: "aws_nat_gateway",
    cdn: "aws_cloudfront_distribution",
    dns: "aws_route53_zone",
    api: "aws_apigatewayv2_api",
    efs: "aws_efs_file_system",
    stream: "aws_kinesis_stream",
    key: "aws_kms_key",
  };
  const main = new Map(design.components.map((c) => [c.id, res(MAIN_TYPE[c.kind], c.name)]));
  const ref = (c: TComponent) => (main.get(c.id) as TRef).ref;
  // What sits in the VPC has its own security group.
  const hasGroup = hasSecurityGroup;
  const group = new Map(design.components.filter(hasGroup).map((c) => [c.id, res("aws_security_group", c.name)]));
  const groupOf = (c: TComponent) => `${(group.get(c.id) as TRef).ref}.id`;
  /** The key a data store is encrypted with (checkDesign allows one), or none: AWS's own. */
  const keyOf = (c: TComponent) => out(c).find((t) => t.kind === "key");

  /** What a compute component may do: one statement per component it uses (or the queue that triggers it). */
  const statementsOf = (c: TComponent): { actions: string[]; resources: string[] }[] => {
    const uses = out(c).flatMap((t) => {
      const arn = `${ref(t)}.arn`;
      switch (t.kind) {
        case "queue":
          return [{ actions: ["sqs:GetQueueAttributes", "sqs:GetQueueUrl", "sqs:SendMessage"], resources: [arn] }];
        case "table":
          return [
            {
              actions: ["dynamodb:BatchGetItem", "dynamodb:BatchWriteItem", "dynamodb:DeleteItem", "dynamodb:DescribeTable", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:Scan", "dynamodb:UpdateItem"],
              resources: [arn, `"\${${arn}}/index/*"`],
            },
          ];
        case "bucket":
          return [
            { actions: ["s3:ListBucket"], resources: [arn] },
            { actions: ["s3:DeleteObject", "s3:GetObject", "s3:PutObject"], resources: [`"\${${arn}}/*"`] },
          ];
        case "bus":
          return [{ actions: ["events:PutEvents"], resources: [arn] }];
        case "parameter":
          return [{ actions: ["ssm:GetParameter", "ssm:GetParameters"], resources: [arn] }];
        case "secret":
          return [{ actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"], resources: [arn] }];
        case "topic":
          return [{ actions: ["sns:Publish"], resources: [arn] }];
        case "stream":
          return [{ actions: ["kinesis:DescribeStreamSummary", "kinesis:ListShards", "kinesis:PutRecord", "kinesis:PutRecords"], resources: [arn] }];
        default:
          return [];
      }
    });
    const triggers = c.kind === "function" ? into(c).filter((q) => q.kind === "queue" || q.kind === "stream") : [];
    // Data encrypted with a key is read and written through it; what triggers a function is only read. One statement per key, in the order they come.
    const keys = new Map<string, Set<string>>();
    const through = (t: TComponent, actions: string[]) => {
      const key = keyOf(t);
      if (key) keys.set(key.id, new Set([...(keys.get(key.id) ?? []), ...actions]));
    };
    for (const t of out(c)) if (["bucket", "queue", "table", "secret", "stream"].includes(t.kind)) through(t, ["kms:Decrypt", "kms:GenerateDataKey"]);
    for (const q of triggers) through(q, ["kms:Decrypt"]);
    return [
      ...uses,
      ...triggers.map((q) =>
        q.kind === "queue"
          ? { actions: ["sqs:ChangeMessageVisibility", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ReceiveMessage"], resources: [`${ref(q)}.arn`] }
          : { actions: ["kinesis:DescribeStream", "kinesis:DescribeStreamSummary", "kinesis:GetRecords", "kinesis:GetShardIterator", "kinesis:ListShards", "kinesis:ListStreams"], resources: [`${ref(q)}.arn`] },
      ),
      ...[...keys].map(([id, actions]) => ({ actions: [...actions].sort(), resources: [`${ref(byId.get(id) as TComponent)}.arn`] })),
    ];
  };
  const role = new Map(
    design.components.filter((c) => c.kind === "function" || ((c.kind === "instance" || c.kind === "group") && statementsOf(c).length > 0)).map((c) => [c.id, res("aws_iam_role", c.name)]),
  );
  const policy = new Map(design.components.filter((c) => role.has(c.id) && statementsOf(c).length > 0).map((c) => [c.id, res("aws_iam_role_policy", c.name)]));

  /** The role, its policy (and for an instance its profile). */
  const access = (c: TComponent, assume: TRef): THclItem[] => {
    const r = role.get(c.id) as TRef;
    const items: THclItem[] = [resource(r, [attr("name", str(`${c.name}-role`)), attr("assume_role_policy", `${assume.ref}.json`)])];
    const p = policy.get(c.id);
    if (p) {
      const doc = data("aws_iam_policy_document", c.name);
      items.push(
        resource(
          doc,
          statementsOf(c).map((s) => block("statement", [], [attr("actions", list(s.actions.map(str))), attr("resources", list(s.resources))])),
        ),
        resource(p, [attr("name", str("access")), attr("role", `${r.ref}.id`), attr("policy", `${doc.ref}.json`)]),
      );
    }
    return items;
  };

  /** A security group: TCP in on a port from other groups or address ranges, and all traffic out unless `closed`. */
  type TIngress = { port: number; groups: string[] } | { port: number; cidrs: string[] };
  const securityGroup = (c: TComponent, ingress: TIngress[], closed = false): THclItem =>
    resource(group.get(c.id) as TRef, [
      attr("name", str(c.name)),
      attr("vpc_id", `${net.vpc.ref}.id`),
      ...ingress.map((i) =>
        block("ingress", [], [
          attr("from_port", String(i.port)),
          attr("to_port", String(i.port)),
          attr("protocol", str("tcp")),
          // Sorted: AWS keeps them as a set, so the text doesn't follow the order of the connections.
          "groups" in i ? attr("security_groups", list([...i.groups].sort())) : attr("cidr_blocks", list(i.cidrs)),
        ]),
      ),
      ...(closed ? [] : [block("egress", [], ALL_OUT)]),
    ]);

  // A bus's rules, made by whichever section needs one first (the bus's, or its target queue's policy).
  const rules = new Map<string, TRef>();
  const instanceGroups = new Map<string, TRef>();
  const sections: THclItem[][] = [];
  for (const c of design.components) {
    const self = main.get(c.id) as TRef;
    const n = c.name;
    const items: THclItem[] = [comment(`--- ${n}: ${KIND_INFO[c.kind].label}`)];
    /** An instance's or group's security group (balancers in on their target port; for an instance, callers on its app port), role and profile. */
    const machineAccess = (c: Extract<TComponent, { kind: "instance" | "group" }>): TRef | null => {
      const ports = new Map<number, string[]>();
      const allow = (port: number, from: TComponent) => ports.set(port, [...(ports.get(port) ?? []), groupOf(from)]);
      for (const t of into(c)) {
        if (t.kind === "balancer") allow(t.options.targetPort, t);
        else if (c.kind === "instance" && (t.kind === "instance" || t.kind === "function") && hasGroup(t)) allow(c.options.appPort, t);
      }
      items.push(securityGroup(c, [...ports].map(([port, groups]) => ({ port, groups }))));
      const r = role.get(c.id);
      if (!r) return null;
      const profile = res("aws_iam_instance_profile", c.name);
      items.push(...access(c, ec2Assume), resource(profile, [attr("name", str(`${c.name}-role`)), attr("role", `${r.ref}.name`)]));
      return profile;
    };
    switch (c.kind) {
      case "instance": {
        // Each balancer that forwards here may reach the instance on its target port; each instance or function that connects to it, on its app port.
        const profile = machineAccess(c);
        items.push(
          resource(self, [
            attr("ami", `${(isArm(c.options.instanceType) ? amiArm : amiX86).ref}.value`),
            attr("instance_type", str(c.options.instanceType)),
            attr("subnet_id", `${(c.options.public ? net.publicSubnet : net.privateSubnet).ref}[${c.options.zone === "b" ? 1 : 0}].id`),
            attr("associate_public_ip_address", String(c.options.public)),
            attr("vpc_security_group_ids", list([groupOf(c)])),
            ...(profile ? [attr("iam_instance_profile", `${profile.ref}.name`)] : []),
            block("root_block_device", [], [attr("volume_size", String(c.options.volumeGb)), attr("volume_type", str(c.options.volumeType))]),
            attr("tags", object([["Name", str(n)]])),
            comment("A newer AMI would replace the instance: keep the one it started with."),
            block("lifecycle", [], [attr("ignore_changes", list(["ami"]))]),
          ]),
        );
        break;
      }
      case "balancer": {
        const internal = c.options.scheme === "internal";
        // What connects to it: an internal balancer lets only them in; an internet-facing one names them too, which changes nothing but keeps the connection readable.
        const callers = into(c).filter((t) => (t.kind === "instance" || t.kind === "function") && hasGroup(t)).map(groupOf);
        const ingress: TIngress[] = internal && callers.length ? [] : [{ port: c.options.port, cidrs: [internal ? `${net.vpc.ref}.cidr_block` : str("0.0.0.0/0")] }];
        if (callers.length) ingress.push({ port: c.options.port, groups: callers });
        items.push(
          comment(internal ? (callers.length ? "Reached only from what connects to it." : "Reached from inside the VPC only.") : "Reached from the internet."),
          securityGroup(c, ingress),
          comment("A load balancer takes about a minute: the provider waits for it."),
          resource(self, [
            attr("name", str(n)),
            attr("internal", String(internal)),
            attr("load_balancer_type", str("application")),
            attr("security_groups", list([groupOf(c)])),
            attr("subnets", internal ? privateSubnets : publicSubnets),
            ...(internal ? [] : [attr("depends_on", list([net.igw.ref]))]),
          ]),
        );
        const targets = out(c);
        const fronted = targets.filter((t) => t.kind === "instance");
        const lambdas = targets.filter((t) => t.kind === "function");
        let fallback: TRef | null = null;
        if (fronted.length || targets.some((t) => t.kind === "group")) {
          fallback = instanceGroup(c);
          items.push(
            resource(fallback, [
              attr("port", String(c.options.targetPort)),
              attr("protocol", str("HTTP")),
              attr("vpc_id", `${net.vpc.ref}.id`),
              attr("tags", object([["Name", str(`${n}-instances`)]])),
            ]),
            ...fronted.map((t) =>
              resource(res("aws_lb_target_group_attachment", `${n}-${t.name}`), [attr("target_group_arn", `${fallback?.ref}.arn`), attr("target_id", `${ref(t)}.id`), attr("port", String(c.options.targetPort))]),
            ),
          );
        }
        const lambdaGroups = lambdas.map((t) => {
          const tg = res("aws_lb_target_group", `${n}-${t.name}`);
          const permission = res("aws_lambda_permission", `${n}-${t.name}`);
          items.push(
            resource(tg, [attr("target_type", str("lambda")), attr("tags", object([["Name", str(`${n}-${t.name}`)]]))]),
            comment(`Without it the load balancer can't call ${t.name}.`),
            resource(permission, [
              attr("statement_id", str(`alb-${n}`)),
              attr("action", str("lambda:InvokeFunction")),
              attr("function_name", `${ref(t)}.function_name`),
              attr("principal", str("elasticloadbalancing.amazonaws.com")),
              attr("source_arn", `${tg.ref}.arn`),
            ]),
            resource(res("aws_lb_target_group_attachment", `${n}-${t.name}`), [attr("target_group_arn", `${tg.ref}.arn`), attr("target_id", `${ref(t)}.arn`), attr("depends_on", list([permission.ref]))]),
          );
          return { t, tg };
        });
        // The instances (and groups) answer what no rule matches; functions answer their own path. With neither, the first function answers the rest.
        const byPath = fallback ? lambdaGroups : lambdaGroups.slice(1);
        const listener = res("aws_lb_listener", n);
        items.push(
          resource(listener, [
            attr("load_balancer_arn", `${self.ref}.arn`),
            attr("port", String(c.options.port)),
            attr("protocol", str("HTTP")),
            block("default_action", [], [attr("type", str("forward")), attr("target_group_arn", `${(fallback ?? lambdaGroups[0]?.tg)?.ref}.arn`)]),
          ]),
          ...byPath.map(({ t, tg }, i) =>
            resource(res("aws_lb_listener_rule", `${n}-${t.name}`), [
              attr("listener_arn", `${listener.ref}.arn`),
              attr("priority", String((i + 1) * 10)),
              block("condition", [], [block("path_pattern", [], [attr("values", list([str(`/${t.name}`), str(`/${t.name}/*`)]))])]),
              block("action", [], [attr("type", str("forward")), attr("target_group_arn", `${tg.ref}.arn`)]),
            ]),
          ),
        );
        break;
      }
      case "database":
      case "cache": {
        const port = c.kind === "database" ? (c.options.engine === "mysql" ? 3306 : 5432) : 6379;
        const callers = into(c).filter(hasGroup).map(groupOf);
        const subnets = res(c.kind === "database" ? "aws_db_subnet_group" : "aws_elasticache_subnet_group", n);
        items.push(
          resource(subnets, [attr("name", str(n)), attr("subnet_ids", privateSubnets)]),
          comment(callers.length ? `Only what connects to ${n} reaches it, on port ${port}.` : `Nothing connects to ${n} yet: nothing reaches it.`),
          securityGroup(c, callers.length ? [{ port, groups: callers }] : [], true),
        );
        if (c.kind === "database") {
          items.push(
            comment("A database takes about 80 seconds. RDS keeps its password in Secrets Manager: none is written here or in the state.\nNo final snapshot on destroy: set skip_final_snapshot = false and a final_snapshot_identifier to keep the data."),
            resource(self, [
              attr("identifier", str(n)),
              attr("engine", str(c.options.engine)),
              attr("engine_version", str(c.options.engine === "mysql" ? "8.0" : "17")),
              attr("instance_class", str(c.options.instanceClass)),
              attr("allocated_storage", String(c.options.storageGb)),
              attr("storage_type", str("gp2")),
              ...(keyOf(c) ? [attr("storage_encrypted", "true"), attr("kms_key_id", `${ref(keyOf(c) as TComponent)}.arn`)] : []),
              attr("multi_az", String(c.options.multiAz)),
              attr("db_name", str("app")),
              attr("username", str("app")),
              attr("manage_master_user_password", "true"),
              attr("db_subnet_group_name", `${subnets.ref}.name`),
              attr("vpc_security_group_ids", list([groupOf(c)])),
              attr("skip_final_snapshot", "true"),
            ]),
          );
        } else {
          items.push(
            resource(self, [
              attr("replication_group_id", str(n)),
              attr("description", str(n)),
              attr("engine", str(c.options.engine)),
              attr("engine_version", str(c.options.engine === "redis" ? "7.1" : "8.0")),
              attr("node_type", str(c.options.nodeType)),
              attr("num_cache_clusters", String(c.options.nodes)),
              attr("automatic_failover_enabled", String(c.options.nodes > 1)),
              attr("subnet_group_name", `${subnets.ref}.name`),
              attr("security_group_ids", list([groupOf(c)])),
              comment("The emulator reports another port than the one asked for: without this, every apply would replace the cache."),
              block("lifecycle", [], [attr("ignore_changes", list(["port"]))]),
            ]),
          );
        }
        break;
      }
      case "bucket":
        items.push(
          comment("Bucket names are global on AWS: there it gets the account ID. Only the emulator's is emptied on destroy."),
          resource(self, [attr("bucket", `local.on_emulator ? ${str(n)} : "${n}-\${${me.ref}.account_id}"`), attr("force_destroy", "local.on_emulator")]),
        );
        if (c.options.versioning) {
          items.push(resource(res("aws_s3_bucket_versioning", n), [attr("bucket", `${self.ref}.id`), block("versioning_configuration", [], [attr("status", str("Enabled"))])]));
        }
        {
          const key = keyOf(c);
          if (key) {
            items.push(
              comment(`New objects are encrypted with ${key.name}. A bucket key cuts the calls to KMS, and their cost.`),
              resource(res("aws_s3_bucket_server_side_encryption_configuration", n), [
                attr("bucket", `${self.ref}.id`),
                block("rule", [], [block("apply_server_side_encryption_by_default", [], [attr("sse_algorithm", str("aws:kms")), attr("kms_master_key_id", `${ref(key)}.arn`)]), attr("bucket_key_enabled", "true")]),
              ]),
            );
          }
        }
        {
          const cdns = into(c).filter((t) => t.kind === "cdn");
          if (cdns.length) {
            const doc = data("aws_iam_policy_document", `${n}-cdn`);
            items.push(
              comment(`Only ${cdns.map((t) => t.name).join(" and ")} may read objects: the bucket stays private.`),
              resource(doc, [
                block("statement", [], [
                  attr("actions", list([str("s3:GetObject")])),
                  attr("resources", list([`"\${${self.ref}.arn}/*"`])),
                  block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str("cloudfront.amazonaws.com")]))]),
                  block("condition", [], [attr("test", str("StringEquals")), attr("variable", str("AWS:SourceArn")), attr("values", list(cdns.map((t) => `${ref(t)}.arn`)))]),
                ]),
              ]),
              resource(res("aws_s3_bucket_policy", n), [attr("bucket", `${self.ref}.id`), attr("policy", `${doc.ref}.json`)]),
            );
          }
        }
        break;
      case "table": {
        const provisioned = c.options.billing === "provisioned";
        const keys = [c.options.partitionKey, ...(c.options.sortKey ? [c.options.sortKey] : [])];
        items.push(
          resource(self, [
            attr("name", str(n)),
            attr("billing_mode", str(provisioned ? "PROVISIONED" : "PAY_PER_REQUEST")),
            ...(provisioned ? [attr("read_capacity", String(c.options.read)), attr("write_capacity", String(c.options.write))] : []),
            attr("hash_key", str(c.options.partitionKey)),
            ...(c.options.sortKey ? [attr("range_key", str(c.options.sortKey))] : []),
            ...keys.map((k) => block("attribute", [], [attr("name", str(k)), attr("type", str("S"))])),
            ...(keyOf(c) ? [block("server_side_encryption", [], [attr("enabled", "true"), attr("kms_key_arn", `${ref(keyOf(c) as TComponent)}.arn`)])] : []),
          ]),
        );
        break;
      }
      case "queue": {
        const fifo = c.options.fifo;
        const suffix = fifo ? ".fifo" : "";
        const workers = out(c).filter((t) => t.kind === "function");
        const key = keyOf(c);
        // Its dead-letter queue too: the messages stay encrypted with the same key.
        const encrypted = key ? [attr("kms_master_key_id", `${ref(key)}.arn`)] : [];
        let dlq: TRef | null = null;
        if (c.options.deadLetter) {
          dlq = res("aws_sqs_queue", `${n}-dlq`);
          items.push(
            comment("Messages that fail 5 times move here, and stay 14 days."),
            resource(dlq, [attr("name", str(`${n}-dlq${suffix}`)), ...(fifo ? [attr("fifo_queue", "true")] : []), attr("message_retention_seconds", "1209600"), ...encrypted]),
          );
        }
        items.push(
          ...(workers.length ? [comment("Six times the function's timeout, as AWS advises: a message isn't handed out again while it runs.")] : []),
          resource(self, [
            attr("name", str(`${n}${suffix}`)),
            ...(fifo ? [attr("fifo_queue", "true"), attr("content_based_deduplication", "true")] : []),
            ...(workers.length ? [attr("visibility_timeout_seconds", "180")] : []),
            ...(dlq ? [attr("redrive_policy", `jsonencode(${object([["deadLetterTargetArn", `${dlq.ref}.arn`], ["maxReceiveCount", "5"]])})`)] : []),
            ...encrypted,
          ]),
        );
        for (const t of workers) {
          const p = policy.get(t.id) as TRef;
          items.push(
            resource(res("aws_lambda_event_source_mapping", `${n}-${t.name}`), [
              attr("event_source_arn", `${self.ref}.arn`),
              attr("function_name", `${ref(t)}.arn`),
              attr("batch_size", "10"),
              attr("depends_on", list([p.ref])),
            ]),
          );
        }
        // The rules of buses and the topics that send here may: without this, nothing arrives and no error says so.
        const buses = into(c).filter((b) => b.kind === "bus");
        const topics = into(c).filter((t) => t.kind === "topic");
        if (buses.length || topics.length) {
          const doc = data("aws_iam_policy_document", `${n}-${topics.length ? "senders" : "events"}`);
          const statement = (service: string, sources: string[]) =>
            block("statement", [], [
              attr("actions", list([str("sqs:SendMessage")])),
              attr("resources", list([`${self.ref}.arn`])),
              block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str(service)]))]),
              block("condition", [], [attr("test", str("ArnEquals")), attr("variable", str("aws:SourceArn")), attr("values", list(sources))]),
            ]);
          items.push(
            comment(`Without it ${[buses.length ? "the bus's rules" : "", topics.length ? "the topics" : ""].filter(Boolean).join(" and ")} send nothing here, and no error says so.`),
            resource(doc, [
              ...(buses.length ? [statement("events.amazonaws.com", buses.map((b) => `${ruleRef(b, c).ref}.arn`))] : []),
              ...(topics.length ? [statement("sns.amazonaws.com", topics.map((t) => `${ref(t)}.arn`))] : []),
            ]),
            resource(res("aws_sqs_queue_policy", n), [attr("queue_url", `${self.ref}.url`), attr("policy", `${doc.ref}.json`)]),
          );
        }
        break;
      }
      case "function": {
        const node = c.options.runtime.startsWith("nodejs");
        const code = data("archive_file", n);
        const logs = res("aws_iam_role_policy_attachment", `${n}-logs`);
        const r = role.get(c.id) as TRef;
        items.push(
          comment("Placeholder code, so that it applies: replace it with yours."),
          resource(code, [
            attr("type", str("zip")),
            attr("output_path", `"\${path.module}/.build/${n}.zip"`),
            block("source", [], [attr("filename", str(node ? "index.mjs" : "main.py")), attr("content", heredoc(node ? "JS" : "PY", node ? NODE_CODE : PYTHON_CODE))]),
          ]),
          ...access(c, lambdaAssume),
          comment(c.options.inVpc ? "Logs, and the network interfaces it needs in the VPC." : "Without it the function writes no log."),
          resource(logs, [
            attr("role", `${r.ref}.name`),
            attr("policy_arn", str(`arn:aws:iam::aws:policy/service-role/${c.options.inVpc ? "AWSLambdaVPCAccessExecutionRole" : "AWSLambdaBasicExecutionRole"}`)),
          ]),
        );
        if (c.options.inVpc) items.push(securityGroup(c, []));
        items.push(
          resource(self, [
            attr("function_name", str(n)),
            attr("role", `${r.ref}.arn`),
            attr("runtime", str(c.options.runtime)),
            attr("handler", str(node ? "index.handler" : "main.handler")),
            attr("filename", `${code.ref}.output_path`),
            attr("source_code_hash", `${code.ref}.output_base64sha256`),
            attr("memory_size", String(c.options.memoryMb)),
            attr("timeout", "30"),
            ...(c.options.inVpc ? [block("vpc_config", [], [attr("subnet_ids", privateSubnets), attr("security_group_ids", list([groupOf(c)]))])] : []),
            attr("depends_on", list([logs.ref])),
          ]),
        );
        break;
      }
      case "bus": {
        items.push(resource(self, [attr("name", str(n))]));
        for (const t of out(c)) {
          if (t.kind !== "queue" && t.kind !== "function") continue;
          const rule = ruleRef(c, t);
          const ruleName = busRuleName(n, t.name);
          items.push(
            comment(`Events with source ${c.options.source} go to ${t.name}.`),
            resource(rule, [attr("name", str(ruleName)), attr("event_bus_name", `${self.ref}.name`), attr("event_pattern", `jsonencode(${object([["source", list([str(c.options.source)])]])})`)]),
            resource(res("aws_cloudwatch_event_target", ruleName), [
              attr("rule", `${rule.ref}.name`),
              attr("event_bus_name", `${self.ref}.name`),
              attr("target_id", str(t.name)),
              attr("arn", `${ref(t)}.arn`),
              ...(t.kind === "queue" && t.options.fifo ? [block("sqs_target", [], [attr("message_group_id", str(n))])] : []),
            ]),
          );
          if (t.kind === "function") {
            items.push(
              comment(`Without it the rule doesn't call ${t.name}, and nothing says so.`),
              resource(res("aws_lambda_permission", ruleName), [
                attr("statement_id", str(`events-${ruleName}`)),
                attr("action", str("lambda:InvokeFunction")),
                attr("function_name", `${ref(t)}.function_name`),
                attr("principal", str("events.amazonaws.com")),
                attr("source_arn", `${rule.ref}.arn`),
              ]),
            );
          }
        }
        break;
      }
      case "parameter": {
        const target = c.options.refersTo ? byId.get(c.options.refersTo) : undefined;
        // Name: the component's, which AWS keeps nowhere else ("Open as a design" reads it back).
        items.push(
          resource(self, [
            attr("name", str(c.options.path)),
            attr("type", str("String")),
            attr("value", target ? addressOf(target) : str(c.options.value)),
            attr("tags", object([["Name", str(n)]])),
          ]),
        );
        break;
      }
      case "secret":
        items.push(
          comment(`Its value is set after apply, never here: aws secretsmanager put-secret-value --secret-id ${n} --secret-string '...'\nDeleted at once on destroy, so that the name can be used again.`),
          resource(self, [attr("name", str(n)), ...(keyOf(c) ? [attr("kms_key_id", `${ref(keyOf(c) as TComponent)}.arn`)] : []), attr("recovery_window_in_days", "0")]),
        );
        break;
      case "group": {
        const profile = machineAccess(c);
        const template = res("aws_launch_template", n);
        const balancers = into(c).filter((b) => b.kind === "balancer");
        const o = c.options;
        items.push(
          comment("What each instance starts from. Its Name tag is the group's; the group adds Project and Environment.\nThe group passes its tags to instances only: volumes get theirs here."),
          resource(template, [
            attr("name", str(n)),
            attr("image_id", `${(isArm(o.instanceType) ? amiArm : amiX86).ref}.value`),
            attr("instance_type", str(o.instanceType)),
            attr("vpc_security_group_ids", list([groupOf(c)])),
            attr("update_default_version", "true"),
            ...(profile ? [block("iam_instance_profile", [], [attr("name", `${profile.ref}.name`)])] : []),
            block("block_device_mappings", [], [attr("device_name", str("/dev/xvda")), block("ebs", [], [attr("volume_size", String(o.volumeGb)), attr("volume_type", str(o.volumeType))])]),
            block("tag_specifications", [], [attr("resource_type", str("instance")), attr("tags", object([["Name", str(n)]]))]),
            block("tag_specifications", [], [attr("resource_type", str("volume")), attr("tags", object([["Name", str(n)], ["Project", "var.project"], ["Environment", "var.target"]]))]),
          ]),
          comment(
            [
              "In both private subnets: when a zone fails, the group launches its instances in the other.",
              balancers.length ? "Unhealthy in the load balancer's checks: replaced." : "Unhealthy in EC2's status checks: replaced.",
              "Provider tags don't reach a group: its tags are written here, and passed on to its instances.",
              ...(o.scaleOnCpu ? ["The policy changes the desired count: Terraform leaves it alone after the first apply."] : []),
            ].join("\n"),
          ),
          resource(self, [
            attr("name", str(n)),
            attr("min_size", String(o.min)),
            attr("max_size", String(o.max)),
            attr("desired_capacity", String(o.desired)),
            attr("vpc_zone_identifier", privateSubnets),
            ...(balancers.length ? [attr("target_group_arns", list(balancers.map((b) => `${instanceGroup(b).ref}.arn`))), attr("health_check_type", str("ELB"))] : []),
            block("launch_template", [], [attr("id", `${template.ref}.id`), attr("version", str("$Latest"))]),
            block("tag", [], [attr("key", str("Project")), attr("value", "var.project"), attr("propagate_at_launch", "true")]),
            block("tag", [], [attr("key", str("Environment")), attr("value", "var.target"), attr("propagate_at_launch", "true")]),
            ...(o.scaleOnCpu ? [block("lifecycle", [], [attr("ignore_changes", list(["desired_capacity"]))])] : []),
          ]),
        );
        if (o.scaleOnCpu) {
          items.push(
            comment(`Adds instances when the group's average CPU is above ${o.cpuTarget}%, removes them below.`),
            resource(res("aws_autoscaling_policy", n), [
              attr("name", str(`${n}-cpu`)),
              attr("autoscaling_group_name", `${self.ref}.name`),
              attr("policy_type", str("TargetTrackingScaling")),
              block("target_tracking_configuration", [], [
                block("predefined_metric_specification", [], [attr("predefined_metric_type", str("ASGAverageCPUUtilization"))]),
                attr("target_value", String(o.cpuTarget)),
              ]),
            ]),
          );
        }
        break;
      }
      case "topic": {
        const fifo = c.options.fifo;
        items.push(resource(self, [attr("name", str(fifo ? `${n}.fifo` : n)), ...(fifo ? [attr("fifo_topic", "true"), attr("content_based_deduplication", "true")] : [])]));
        for (const t of out(c)) {
          if (t.kind === "queue") {
            items.push(
              comment(`Raw delivery: ${t.name} gets the message itself, not SNS's JSON around it.`),
              resource(res("aws_sns_topic_subscription", `${n}-${t.name}`), [
                attr("topic_arn", `${self.ref}.arn`),
                attr("protocol", str("sqs")),
                attr("endpoint", `${ref(t)}.arn`),
                attr("raw_message_delivery", "true"),
              ]),
            );
          } else if (t.kind === "function") {
            items.push(
              resource(res("aws_sns_topic_subscription", `${n}-${t.name}`), [attr("topic_arn", `${self.ref}.arn`), attr("protocol", str("lambda")), attr("endpoint", `${ref(t)}.arn`)]),
              comment(`Without it the topic can't call ${t.name}.`),
              resource(res("aws_lambda_permission", `${n}-${t.name}`), [
                attr("statement_id", str(`sns-${n}`)),
                attr("action", str("lambda:InvokeFunction")),
                attr("function_name", `${ref(t)}.function_name`),
                attr("principal", str("sns.amazonaws.com")),
                attr("source_arn", `${self.ref}.arn`),
              ]),
            );
          }
        }
        break;
      }
      case "nat": {
        const count = c.options.perZone ? "2" : "1";
        const zoneName = (base: string) => (c.options.perZone ? `"${base}-\${count.index == 0 ? "a" : "b"}"` : str(`${base}-a`));
        const address = res("aws_eip", n);
        const routes = res("aws_route_table", "private");
        items.push(
          comment(
            c.options.perZone
              ? "One NAT gateway in each zone's public subnet, and each private subnet goes out through its own zone's."
              : "One NAT gateway, in the first zone: both private subnets go out through it (if that zone fails, they lose the internet).",
          ),
          resource(address, [attr("count", count), attr("domain", str("vpc")), attr("tags", object([["Name", zoneName(n)]]))]),
          resource(self, [
            attr("count", count),
            attr("allocation_id", `${address.ref}[count.index].id`),
            attr("subnet_id", `${net.publicSubnet.ref}[count.index].id`),
            attr("tags", object([["Name", zoneName(n)]])),
            attr("depends_on", list([net.igw.ref])),
          ]),
          resource(routes, [
            attr("count", count),
            attr("vpc_id", `${net.vpc.ref}.id`),
            block("route", [], [attr("cidr_block", str("0.0.0.0/0")), attr("nat_gateway_id", `${self.ref}[count.index].id`)]),
            attr("tags", object([["Name", zoneName(`${d}-private`)]])),
          ]),
          resource(res("aws_route_table_association", "private"), [
            attr("count", "2"),
            attr("subnet_id", `${net.privateSubnet.ref}[count.index].id`),
            attr("route_table_id", `${routes.ref}[${c.options.perZone ? "count.index" : "0"}].id`),
          ]),
        );
        break;
      }
      case "cdn": {
        const origins = out(c).filter((t): t is Extract<TComponent, { kind: "bucket" | "balancer" }> => t.kind === "bucket" || t.kind === "balancer");
        const control = origins.some((t) => t.kind === "bucket") ? res("aws_cloudfront_origin_access_control", n) : null;
        const behaviour = (t: (typeof origins)[number]): THclItem[] =>
          t.kind === "bucket"
            ? [
                attr("target_origin_id", str(t.name)),
                attr("viewer_protocol_policy", str("redirect-to-https")),
                attr("allowed_methods", list([str("GET"), str("HEAD")])),
                attr("cached_methods", list([str("GET"), str("HEAD")])),
                comment("CachingOptimized, a managed policy."),
                attr("cache_policy_id", str(CACHING_OPTIMIZED)),
              ]
            : [
                attr("target_origin_id", str(t.name)),
                attr("viewer_protocol_policy", str("redirect-to-https")),
                attr("allowed_methods", list(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"].map(str))),
                attr("cached_methods", list([str("GET"), str("HEAD")])),
                comment("CachingDisabled and AllViewer, managed policies: an app's answers aren't cached, and it sees the whole request."),
                attr("cache_policy_id", str(CACHING_DISABLED)),
                attr("origin_request_policy_id", str(ALL_VIEWER)),
              ];
        const [first, ...rest] = origins;
        if (control) {
          items.push(
            comment("Signs CloudFront's requests to the bucket, so the bucket can stay private."),
            resource(control, [
              attr("name", str(n)),
              attr("origin_access_control_origin_type", str("s3")),
              attr("signing_behavior", str("always")),
              attr("signing_protocol", str("sigv4")),
            ]),
          );
        }
        items.push(
          comment(
            [
              rest.length ? `${first?.name} answers by default; ${rest.map((t) => `/${t.name}/*`).join(", ")} go to ${rest.map((t) => t.name).join(", ")}.` : `Every request goes to ${first?.name}.`,
              "HTTP is redirected to HTTPS. On AWS a distribution takes several minutes to deploy: the provider waits.",
            ].join("\n"),
          ),
          resource(self, [
            attr("enabled", "true"),
            attr("comment", str(n)),
            attr("price_class", str(c.options.priceClass)),
            ...(first?.kind === "bucket" ? [attr("default_root_object", str("index.html"))] : []),
            ...origins.map((t) =>
              block(
                "origin",
                [],
                t.kind === "bucket"
                  ? [attr("domain_name", `${ref(t)}.bucket_regional_domain_name`), attr("origin_id", str(t.name)), attr("origin_access_control_id", `${control?.ref}.id`)]
                  : [
                      attr("domain_name", `${ref(t)}.dns_name`),
                      attr("origin_id", str(t.name)),
                      block("custom_origin_config", [], [
                        attr("http_port", String(t.options.port)),
                        attr("https_port", "443"),
                        attr("origin_protocol_policy", str("http-only")),
                        attr("origin_ssl_protocols", list([str("TLSv1.2")])),
                      ]),
                    ],
              ),
            ),
            ...(first ? [block("default_cache_behavior", [], behaviour(first))] : []),
            ...rest.map((t) => block("ordered_cache_behavior", [], [attr("path_pattern", str(`/${t.name}/*`)), ...behaviour(t)])),
            block("restrictions", [], [block("geo_restriction", [], [attr("restriction_type", str("none"))])]),
            block("viewer_certificate", [], [attr("cloudfront_default_certificate", "true")]),
            comment("A distribution has no name: the console reads this one back."),
            attr("tags", object([["Name", str(n)]])),
          ]),
        );
        break;
      }
      case "dns": {
        const o = c.options;
        const record = o.record ? `${o.record}.${o.domain}` : o.domain;
        const targets = out(c).filter((t): t is Extract<TComponent, { kind: "cdn" | "balancer" }> => t.kind === "cdn" || t.kind === "balancer");
        items.push(
          comment(`A public zone. On AWS, point the domain's name servers (at its registrar) to this zone's name_servers.`),
          resource(self, [attr("name", str(o.domain)), attr("tags", object([["Name", str(n)]]))]),
        );
        targets.forEach((t, i) => {
          const policy: THclItem[] =
            o.routing === "failover"
              ? [attr("set_identifier", str(i === 0 ? "primary" : "secondary")), block("failover_routing_policy", [], [attr("type", str(i === 0 ? "PRIMARY" : "SECONDARY"))])]
              : o.routing === "weighted"
                ? [attr("set_identifier", str(t.name)), block("weighted_routing_policy", [], [attr("weight", "1")])]
                : [];
          items.push(
            ...(o.routing === "failover" ? [comment(i === 0 ? `${t.name} answers while it's healthy.` : `${t.name} answers when the primary isn't healthy.`)] : []),
            resource(res("aws_route53_record", `${n}-${t.name}`), [
              attr("zone_id", `${self.ref}.zone_id`),
              attr("name", str(record)),
              attr("type", str("A")),
              ...policy,
              block("alias", [], [
                attr("name", `${ref(t)}.${t.kind === "cdn" ? "domain_name" : "dns_name"}`),
                attr("zone_id", `${ref(t)}.${t.kind === "cdn" ? "hosted_zone_id" : "zone_id"}`),
                ...(t.kind === "balancer" ? [] : [comment("A distribution's health can't be checked through an alias.")]),
                attr("evaluate_target_health", String(t.kind === "balancer")),
              ]),
            ]),
          );
        });
        break;
      }
      case "api": {
        const fns = out(c).filter((t) => t.kind === "function");
        const stage = res("aws_apigatewayv2_stage", n);
        items.push(
          resource(self, [attr("name", str(n)), attr("protocol_type", str("HTTP")), attr("tags", object([["Name", str(n)]]))]),
          comment(`Deployed on every change. Past ${c.options.throttleRate} requests a second (bursts of ${c.options.throttleBurst}), callers get 429.`),
          resource(stage, [
            attr("api_id", `${self.ref}.id`),
            attr("name", str("$default")),
            attr("auto_deploy", "true"),
            block("default_route_settings", [], [attr("throttling_rate_limit", String(c.options.throttleRate)), attr("throttling_burst_limit", String(c.options.throttleBurst))]),
          ]),
        );
        fns.forEach((t, i) => {
          const integration = res("aws_apigatewayv2_integration", `${n}-${t.name}`);
          const target = `"integrations/\${${integration.ref}.id}"`;
          const keys = i === 0 ? ["$default"] : [`ANY /${t.name}`, `ANY /${t.name}/{proxy+}`];
          items.push(
            comment(i === 0 ? `${t.name} answers every route no other matches.` : `${t.name} answers /${t.name} and below.`),
            resource(integration, [
              attr("api_id", `${self.ref}.id`),
              attr("integration_type", str("AWS_PROXY")),
              attr("integration_uri", `${ref(t)}.invoke_arn`),
              attr("payload_format_version", str("2.0")),
            ]),
            ...keys.map((key, k) => resource(res("aws_apigatewayv2_route", `${n}-${t.name}${k ? "-proxy" : ""}`), [attr("api_id", `${self.ref}.id`), attr("route_key", str(key)), attr("target", target)])),
            comment(`Without it the API can't call ${t.name}.`),
            resource(res("aws_lambda_permission", `${n}-${t.name}`), [
              attr("statement_id", str(`apigateway-${n}`)),
              attr("action", str("lambda:InvokeFunction")),
              attr("function_name", `${ref(t)}.function_name`),
              attr("principal", str("apigateway.amazonaws.com")),
              attr("source_arn", `"\${${self.ref}.execution_arn}/*"`),
            ]),
          );
        });
        break;
      }
      case "efs": {
        const o = c.options;
        const mounters = into(c).filter(hasGroup).map(groupOf);
        const key = keyOf(c);
        items.push(
          comment(mounters.length ? `Only what mounts ${n} reaches it, on NFS (TCP 2049).` : `Nothing mounts ${n} yet: nothing reaches it.`),
          securityGroup(c, mounters.length ? [{ port: 2049, groups: mounters }] : [], true),
          comment(
            [
              key ? `Encrypted with ${key.name}.` : "Encrypted with AWS's own key for EFS.",
              ...(o.lifecycle === "none" ? [] : [`Files nobody reads for ${o.lifecycle} days move to Infrequent Access, and back on their first read.`]),
            ].join("\n"),
          ),
          resource(self, [
            attr("creation_token", str(n)),
            attr("encrypted", "true"),
            ...(key ? [attr("kms_key_id", `${ref(key)}.arn`)] : []),
            attr("throughput_mode", str(o.throughput)),
            ...(o.lifecycle === "none"
              ? []
              : [block("lifecycle_policy", [], [attr("transition_to_ia", str(`AFTER_${o.lifecycle}_DAYS`))]), block("lifecycle_policy", [], [attr("transition_to_primary_storage_class", str("AFTER_1_ACCESS"))])]),
            attr("tags", object([["Name", str(n)]])),
          ]),
          comment(`One mount target in each private subnet. On an instance: sudo dnf install -y amazon-efs-utils, then\nsudo mkdir -p /mnt/${n} && sudo mount -t efs <the file system's ID>:/ /mnt/${n}`),
          resource(res("aws_efs_mount_target", n), [
            attr("count", "2"),
            attr("file_system_id", `${self.ref}.id`),
            attr("subnet_id", `${net.privateSubnet.ref}[count.index].id`),
            attr("security_groups", list([groupOf(c)])),
          ]),
        );
        break;
      }
      case "stream": {
        const o = c.options;
        const key = keyOf(c);
        items.push(
          comment(
            [
              o.mode === "on-demand" ? "On-demand: it adds shards as traffic grows." : `${o.shards} shard${o.shards === 1 ? "" : "s"}: each takes 1 MB/s or 1,000 records a second in.`,
              `Records are kept ${o.retentionHours} hours.${key ? ` Encrypted with ${key.name}.` : ""}`,
            ].join("\n"),
          ),
          resource(self, [
            attr("name", str(n)),
            ...(o.mode === "provisioned" ? [attr("shard_count", String(o.shards))] : []),
            attr("retention_period", String(o.retentionHours)),
            ...(key ? [attr("encryption_type", str("KMS")), attr("kms_key_id", `${ref(key)}.arn`)] : []),
            block("stream_mode_details", [], [attr("stream_mode", str(o.mode === "on-demand" ? "ON_DEMAND" : "PROVISIONED"))]),
          ]),
        );
        for (const t of out(c)) {
          if (t.kind !== "function") continue;
          items.push(
            comment(`${t.name} gets batches of up to 100 records, from the newest when it starts.`),
            resource(res("aws_lambda_event_source_mapping", `${n}-${t.name}`), [
              attr("event_source_arn", `${self.ref}.arn`),
              attr("function_name", `${ref(t)}.arn`),
              attr("starting_position", str("LATEST")),
              attr("batch_size", "100"),
              attr("depends_on", list([(policy.get(t.id) as TRef).ref])),
            ]),
          );
        }
        break;
      }
      case "key": {
        const users = into(c);
        // The services that write to what it encrypts, for you: they need the key too.
        const encryptedQueues = users.filter((t) => t.kind === "queue");
        const topics = encryptedQueues.some((q) => into(q).some((t) => t.kind === "topic"));
        const buses = encryptedQueues.some((q) => into(q).some((t) => t.kind === "bus"));
        const cdns = [...new Set(users.filter((t) => t.kind === "bucket").flatMap((b) => into(b).filter((t) => t.kind === "cdn")))];
        const service = (name: string, actions: string[], more: THclItem[] = []) =>
          block("statement", [], [
            attr("actions", list(actions.map(str))),
            attr("resources", list([str("*")])),
            block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str(name)]))]),
            ...more,
          ]);
        const doc = data("aws_iam_policy_document", n);
        items.push(
          comment(
            [
              "The account manages the key, and its IAM policies say who may use it.",
              ...(topics ? ["SNS encrypts what topics send to its queues."] : []),
              ...(buses ? ["EventBridge encrypts what rules send to its queues."] : []),
              ...(cdns.length ? [`${cdns.map((t) => t.name).join(" and ")} may decrypt the objects of its buckets.`] : []),
            ].join("\n"),
          ),
          resource(doc, [
            block("statement", [], [
              attr("actions", list([str("kms:*")])),
              attr("resources", list([str("*")])),
              block("principals", [], [attr("type", str("AWS")), attr("identifiers", list([`"arn:aws:iam::\${${me.ref}.account_id}:root"`]))]),
            ]),
            ...(topics ? [service("sns.amazonaws.com", ["kms:Decrypt", "kms:GenerateDataKey"])] : []),
            ...(buses ? [service("events.amazonaws.com", ["kms:Decrypt", "kms:GenerateDataKey"])] : []),
            ...(cdns.length
              ? [service("cloudfront.amazonaws.com", ["kms:Decrypt"], [block("condition", [], [attr("test", str("StringEquals")), attr("variable", str("AWS:SourceArn")), attr("values", list(cdns.map((t) => `${ref(t)}.arn`).sort()))])])]
              : []),
          ]),
          comment(
            [
              c.options.rotation ? "New key material every year: what it encrypted before still decrypts." : "",
              "On destroy it is deleted after 7 days, the shortest wait: until then the deletion can be cancelled.",
              "A key has no name: the console reads this one back.",
            ]
              .filter(Boolean)
              .join("\n"),
          ),
          resource(self, [
            attr("description", str(n)),
            attr("enable_key_rotation", String(c.options.rotation)),
            attr("deletion_window_in_days", "7"),
            attr("policy", `${doc.ref}.json`),
            attr("tags", object([["Name", str(n)]])),
          ]),
          resource(res("aws_kms_alias", n), [attr("name", str(`alias/${n}`)), attr("target_key_id", `${self.ref}.key_id`)]),
        );
        break;
      }
    }
    sections.push(items);
  }

  /** A balancer's target group for instances and groups: made once, named by the balancer's section or a group's. */
  function instanceGroup(balancer: TComponent): TRef {
    const found = instanceGroups.get(balancer.id);
    if (found) return found;
    const made = res("aws_lb_target_group", balancer.name);
    instanceGroups.set(balancer.id, made);
    return made;
  }

  /** The rule of a bus for a target: made once, referred to by the queue policy too. */
  function ruleRef(bus: TComponent, target: TComponent): TRef {
    const key = `${bus.id}|${target.id}`;
    const found = rules.get(key);
    if (found) return found;
    const made = res("aws_cloudwatch_event_rule", busRuleName(bus.name, target.name));
    rules.set(key, made);
    return made;
  }

  /** What a parameter holds for a component (HAS_ADDRESS). */
  function addressOf(t: TComponent): string {
    const r = ref(t);
    switch (t.kind) {
      case "balancer":
        return `${r}.dns_name`;
      case "database":
        return `${r}.address`;
      case "cache":
        // Not the port attribute: the emulator leaves it empty.
        return `"redis://\${${r}.primary_endpoint_address}:6379"`;
      case "queue":
        return `${r}.url`;
      case "bucket":
        return `${r}.bucket`;
      case "table":
      case "bus":
        return `${r}.name`;
      case "secret":
        return `${r}.arn`;
      case "function":
        return `${r}.function_name`;
      case "topic":
        return `${r}.arn`;
      case "cdn":
        return `${r}.domain_name`;
      case "api":
        return `${r}.api_endpoint`;
      case "group":
        return `${r}.name`;
      case "dns":
        return `${r}.zone_id`;
      case "efs":
        return `${r}.id`;
      case "stream":
        return `${r}.name`;
      case "key":
        return `${r}.arn`;
      default:
        return str("");
    }
  }

  const head = header(design, { archive: functions.length > 0, services: [...SERVICES, ...MORE_SERVICES.filter(([kind]) => of(kind).length).map(([, s]) => s)] });
  const dataItems: THclItem[] = [];
  if (of("bucket").length || of("key").length) dataItems.push(resource(me, []));
  if (vpc) dataItems.push(resource(zones, []));
  if (machines.some((i) => !isArm(i.options.instanceType))) dataItems.push(resource(amiX86, [attr("name", str(`${AMI_PARAMETER}-x86_64`))]));
  if (machines.some((i) => isArm(i.options.instanceType))) dataItems.push(resource(amiArm, [attr("name", str(`${AMI_PARAMETER}-arm64`))]));
  const assume = (r: TRef, service: string) =>
    resource(r, [block("statement", [], [attr("actions", list([str("sts:AssumeRole")])), block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str(service)]))])])]);
  if (functions.length) dataItems.push(assume(lambdaAssume, "lambda.amazonaws.com"));
  if (machines.some((i) => role.has(i.id))) dataItems.push(assume(ec2Assume, "ec2.amazonaws.com"));

  const network: THclItem[] = vpc
    ? [
        comment("The network: 2 public subnets (with a route to the internet) and 2 private ones, in 2 zones."),
        resource(net.vpc, [attr("cidr_block", str("10.0.0.0/16")), attr("enable_dns_hostnames", "true"), attr("tags", object([["Name", str(`${d}-vpc`)]]))]),
        resource(net.publicSubnet, [
          attr("count", "2"),
          attr("vpc_id", `${net.vpc.ref}.id`),
          attr("cidr_block", `cidrsubnet(${net.vpc.ref}.cidr_block, 8, count.index)`),
          attr("availability_zone", `${zones.ref}.names[count.index]`),
          attr("map_public_ip_on_launch", "true"),
          attr("tags", object([["Name", `"${d}-public-\${count.index == 0 ? "a" : "b"}"`]])),
        ]),
        resource(net.privateSubnet, [
          attr("count", "2"),
          attr("vpc_id", `${net.vpc.ref}.id`),
          attr("cidr_block", `cidrsubnet(${net.vpc.ref}.cidr_block, 8, count.index + 10)`),
          attr("availability_zone", `${zones.ref}.names[count.index]`),
          attr("tags", object([["Name", `"${d}-private-\${count.index == 0 ? "a" : "b"}"`]])),
        ]),
        resource(net.igw, [attr("vpc_id", `${net.vpc.ref}.id`), attr("tags", object([["Name", str(`${d}-igw`)]]))]),
        resource(net.routes, [
          attr("vpc_id", `${net.vpc.ref}.id`),
          block("route", [], [attr("cidr_block", str("0.0.0.0/0")), attr("gateway_id", `${net.igw.ref}.id`)]),
          attr("tags", object([["Name", str(`${d}-public`)]])),
        ]),
        resource(net.routesOf, [attr("count", "2"), attr("subnet_id", `${net.publicSubnet.ref}[count.index].id`), attr("route_table_id", `${net.routes.ref}.id`)]),
      ]
    : [];

  const outputOf = (c: TComponent): [string, string] => {
    if (c.kind === "instance") return ["Instance ID", `${ref(c)}.id`];
    if (c.kind === "parameter") return ["Parameter name", `${ref(c)}.name`];
    if (c.kind === "nat") return ["NAT gateway IDs", `${ref(c)}[*].id`];
    if (c.kind === "dns") return ["Hosted zone: its name servers", `${ref(c)}.name_servers`];
    return [`${KIND_INFO[c.kind].label}: its ${HAS_ADDRESS[c.kind] ?? "name"}`, addressOf(c)];
  };
  const outputs = design.components.map((c) => {
    const [description, value] = outputOf(c);
    return block("output", [ident(c.name)], [attr("description", str(description)), attr("value", value)]);
  });

  return [
    { name: "main.tf", text: hcl([...head, ...dataItems, ...network, ...sections.flat()]) },
    { name: "outputs.tf", text: hcl(outputs) },
    { name: "README.md", text: readme(design) },
    { name: "design.json", text: designJson(design) },
    { name: ".gitignore", text: ".terraform/\n*.tfstate\n*.tfstate.*\n.build/\n" },
  ];
}

function header(design: TDesign, { archive, services }: { archive: boolean; services: string[] }): THclItem[] {
  const d = design.name;
  return [
    comment(
      [
        `${d}: made by the Emulator Console's architecture designer from design.json.`,
        "Apply it to AWS Emulator, or to your AWS account (billed). From the console's repository root, with",
        `this folder in infra/design-${d}:`,
        `  make tf-apply TF_DIR=design-${d}`,
        `  make tf-apply TF_DIR=design-${d} TARGET=aws AWS_PROFILE=<you>`,
        `Every resource is tagged Project and Environment: "Resources by tag" in the console finds them.`,
        "",
        "Provider v5 on purpose: v6 reads S3 bucket tags through the S3 Control API, which can't reach the emulator.",
      ].join("\n"),
    ),
    block("terraform", [], [
      block("required_providers", [], [
        attr("aws", object([["source", str("hashicorp/aws")], ["version", str("~> 5.0")]])),
        ...(archive ? [attr("archive", object([["source", str("hashicorp/archive")], ["version", str("~> 2.0")]]))] : []),
      ]),
    ]),
    block("variable", ["target"], [
      attr("description", str("emulator: AWS Emulator on this machine. aws: your AWS account, with your own credentials (AWS_PROFILE, AWS_* keys or SSO).")),
      attr("type", "string"),
      attr("default", str("emulator")),
      block("validation", [], [attr("condition", 'contains(["emulator", "aws"], var.target)'), attr("error_message", str("target must be emulator or aws."))]),
    ]),
    block("variable", ["project"], [attr("description", str("The Project tag on every resource.")), attr("type", "string"), attr("default", str(d))]),
    block("variable", ["region"], [attr("type", "string"), attr("default", str(design.region))]),
    comment("The Makefile passes EMULATOR_PORT, so the stack can go to another emulator."),
    block("variable", ["emulator_port"], [attr("type", "number"), attr("default", "9297")]),
    block("locals", [], [attr("on_emulator", 'var.target == "emulator"'), attr("emulator", '"https://127.0.0.1:${var.emulator_port}"')]),
    comment("On the emulator: its endpoints and credentials file; the CA comes from AWS_CA_BUNDLE (set by the make\ntargets). On AWS: no endpoints, and the default credential chain."),
    block("provider", ["aws"], [
      attr("region", "var.region"),
      attr("shared_credentials_files", 'local.on_emulator ? [pathexpand("~/.aws/emulator/${var.emulator_port}/emulator_credentials")] : null'),
      attr("skip_metadata_api_check", "local.on_emulator"),
      attr("skip_region_validation", "local.on_emulator"),
      attr("s3_use_path_style", "local.on_emulator"),
      block("default_tags", [], [attr("tags", object([["Project", "var.project"], ["Environment", "var.target"]]))]),
      block("dynamic", ["endpoints"], [attr("for_each", "local.on_emulator ? [local.emulator] : []"), block("content", [], services.map((s) => attr(s, "endpoints.value")))]),
    ]),
  ];
}

function readme(design: TDesign): string {
  const d = design.name;
  const has = (kind: TComponent["kind"]) => design.components.some((c) => c.kind === kind);
  const notes = [
    has("function") ? "- **Functions** run placeholder code (`index.mjs` or `main.py` in `main.tf`): replace it with yours." : "",
    has("secret") ? `- **Secrets** are made empty. Set a value after apply: \`aws secretsmanager put-secret-value --secret-id <name> --secret-string '...'\`.` : "",
    has("database") ? "- **Databases**: RDS keeps the password of user `app` in Secrets Manager (`master_user_secret`). No final snapshot is taken on destroy." : "",
    design.components.some((c) => c.kind === "function" && c.options.inVpc) && !has("nat")
      ? "- **Functions in the VPC** reach other AWS services in the emulator; on AWS they need a NAT gateway or VPC endpoints, which this doesn't make."
      : "",
    has("nat") ? "- **NAT gateways** are billed by the hour and by the GB on AWS, even when idle." : "",
    has("group") ? "- **Auto Scaling groups** launch their instances after apply; instances aren't Terraform resources, and the group replaces them when they fail." : "",
    has("cdn") ? "- **CloudFront** takes several minutes to deploy or delete on AWS. Its domain name is in the outputs; put an `index.html` in a bucket origin to see a page." : "",
    has("dns") ? "- **Route 53** zones are made but not delegated: on AWS, set the domain's name servers at its registrar to the zone's (in the outputs)." : "",
    has("efs") ? "- **EFS file systems** have a mount target in each private subnet; mount one on an instance with `amazon-efs-utils` (see `main.tf`)." : "",
    has("stream") ? "- **Kinesis streams** are billed by the hour on AWS (per shard, or per on-demand stream), even when idle." : "",
    has("key") ? "- **KMS keys** cost $1 a month each on AWS. On destroy they are deleted after 7 days; what they encrypted can't be read after that." : "",
    has("bucket") ? "- **Buckets** get the account ID in their name on AWS, where names are global." : "",
  ].filter(Boolean);
  return `# ${d}

Terraform for the design **${d}** (${design.region}), made by the Emulator Console's architecture designer.
\`design.json\` is the design: open it in the designer to change it, then download the Terraform again.

## Apply

From the console's repository root (Terraform runs in Docker):

\`\`\`bash
unzip ~/Downloads/${d}-terraform.zip -d infra/design-${d}
make tf-apply TF_DIR=design-${d}                               # AWS Emulator
make tf-apply TF_DIR=design-${d} TARGET=aws AWS_PROFILE=<you>  # your AWS account: billed, asks first
make tf-destroy TF_DIR=design-${d}                             # remove it (TARGET=aws as above)
\`\`\`

Every resource is tagged \`Project=${d}\`: the console's **Resources by tag** lists them, with their diagram and cost.

## Notes
${notes.length ? `\n${notes.join("\n")}\n` : "\nNothing to add.\n"}`;
}
