/**
 * A design as Terraform: the files of a folder that `make tf-apply TF_DIR=design-<name>` applies to
 * the emulator, or to an AWS account with TARGET=aws. Same skeleton as infra/terraform-example (the
 * provider points at the emulator only when target is emulator), and the same resources as the
 * diagram (to-diagram.ts) and the cost (to-cost.ts) of the design.
 */
import { designJson } from "../lib/design-file";
import { HAS_ADDRESS } from "../lib/fields";
import { KIND_INFO, type TComponent, type TDesign } from "../model/design";
import { busRuleName, needsVpc } from "../model/to-diagram";
import { attr, block, comment, hcl, heredoc, ident, list, object, str, type THclItem } from "./hcl";

export type TTerraformFile = { name: string; text: string };

/** A resource or data source: its type, its Terraform name, and how other blocks refer to it. */
type TRef = { type: string; name: string; ref: string; data: boolean };

/** Graviton instance types run the arm64 AMI. */
const isArm = (instanceType: string) => /^(t4g|m7g)\./u.test(instanceType);

const SERVICES = ["ec2", "s3", "iam", "sts", "sqs", "ssm", "dynamodb", "elbv2", "rds", "elasticache", "events", "lambda", "secretsmanager"];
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
  const functions = of("function");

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
  };
  const main = new Map(design.components.map((c) => [c.id, res(MAIN_TYPE[c.kind], c.name)]));
  const ref = (c: TComponent) => (main.get(c.id) as TRef).ref;
  // What sits in the VPC has its own security group.
  const hasGroup = needsVpc;
  const group = new Map(design.components.filter(hasGroup).map((c) => [c.id, res("aws_security_group", c.name)]));
  const groupOf = (c: TComponent) => `${(group.get(c.id) as TRef).ref}.id`;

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
        default:
          return [];
      }
    });
    const triggers = c.kind === "function" ? into(c).filter((q) => q.kind === "queue") : [];
    return [...uses, ...triggers.map((q) => ({ actions: ["sqs:ChangeMessageVisibility", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ReceiveMessage"], resources: [`${ref(q)}.arn`] }))];
  };
  const role = new Map(design.components.filter((c) => c.kind === "function" || (c.kind === "instance" && statementsOf(c).length > 0)).map((c) => [c.id, res("aws_iam_role", c.name)]));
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
  const sections: THclItem[][] = [];
  for (const c of design.components) {
    const self = main.get(c.id) as TRef;
    const n = c.name;
    const items: THclItem[] = [comment(`--- ${n}: ${KIND_INFO[c.kind].label}`)];
    switch (c.kind) {
      case "instance": {
        // Each balancer that forwards here may reach the instance on its target port; each instance or function that connects to it, on its app port.
        const ports = new Map<number, string[]>();
        const allow = (port: number, from: TComponent) => ports.set(port, [...(ports.get(port) ?? []), groupOf(from)]);
        for (const t of into(c)) {
          if (t.kind === "balancer") allow(t.options.targetPort, t);
          else if ((t.kind === "instance" || t.kind === "function") && hasGroup(t)) allow(c.options.appPort, t);
        }
        items.push(securityGroup(c, [...ports].map(([port, groups]) => ({ port, groups }))));
        const r = role.get(c.id);
        let profile: TRef | null = null;
        if (r) {
          profile = res("aws_iam_instance_profile", n);
          items.push(...access(c, ec2Assume), resource(profile, [attr("name", str(`${n}-role`)), attr("role", `${r.ref}.name`)]));
        }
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
        if (fronted.length) {
          fallback = res("aws_lb_target_group", n);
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
        // The instances answer what no rule matches; functions answer their own path. With no instance, the first function answers the rest.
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
          ]),
        );
        break;
      }
      case "queue": {
        const fifo = c.options.fifo;
        const suffix = fifo ? ".fifo" : "";
        const workers = out(c).filter((t) => t.kind === "function");
        let dlq: TRef | null = null;
        if (c.options.deadLetter) {
          dlq = res("aws_sqs_queue", `${n}-dlq`);
          items.push(
            comment("Messages that fail 5 times move here, and stay 14 days."),
            resource(dlq, [attr("name", str(`${n}-dlq${suffix}`)), ...(fifo ? [attr("fifo_queue", "true")] : []), attr("message_retention_seconds", "1209600")]),
          );
        }
        items.push(
          ...(workers.length ? [comment("Six times the function's timeout, as AWS advises: a message isn't handed out again while it runs.")] : []),
          resource(self, [
            attr("name", str(`${n}${suffix}`)),
            ...(fifo ? [attr("fifo_queue", "true"), attr("content_based_deduplication", "true")] : []),
            ...(workers.length ? [attr("visibility_timeout_seconds", "180")] : []),
            ...(dlq ? [attr("redrive_policy", `jsonencode(${object([["deadLetterTargetArn", `${dlq.ref}.arn`], ["maxReceiveCount", "5"]])})`)] : []),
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
        // The rules of buses that send here may: without this, nothing arrives and no error says so.
        const buses = into(c).filter((b) => b.kind === "bus");
        if (buses.length) {
          const doc = data("aws_iam_policy_document", `${n}-events`);
          items.push(
            comment("Without it the bus's rules send nothing here, and no error says so."),
            resource(doc, [
              block("statement", [], [
                attr("actions", list([str("sqs:SendMessage")])),
                attr("resources", list([`${self.ref}.arn`])),
                block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str("events.amazonaws.com")]))]),
                block("condition", [], [attr("test", str("ArnEquals")), attr("variable", str("aws:SourceArn")), attr("values", list(buses.map((b) => `${ruleRef(b, c).ref}.arn`)))]),
              ]),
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
          resource(self, [attr("name", str(n)), attr("recovery_window_in_days", "0")]),
        );
        break;
    }
    sections.push(items);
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
      default:
        return str("");
    }
  }

  const head = header(design, { archive: functions.length > 0 });
  const dataItems: THclItem[] = [];
  if (of("bucket").length) dataItems.push(resource(me, []));
  if (vpc) dataItems.push(resource(zones, []));
  if (instances.some((i) => !isArm(i.options.instanceType))) dataItems.push(resource(amiX86, [attr("name", str(`${AMI_PARAMETER}-x86_64`))]));
  if (instances.some((i) => isArm(i.options.instanceType))) dataItems.push(resource(amiArm, [attr("name", str(`${AMI_PARAMETER}-arm64`))]));
  const assume = (r: TRef, service: string) =>
    resource(r, [block("statement", [], [attr("actions", list([str("sts:AssumeRole")])), block("principals", [], [attr("type", str("Service")), attr("identifiers", list([str(service)]))])])]);
  if (functions.length) dataItems.push(assume(lambdaAssume, "lambda.amazonaws.com"));
  if (instances.some((i) => role.has(i.id))) dataItems.push(assume(ec2Assume, "ec2.amazonaws.com"));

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

  const outputs = design.components.map((c) =>
    block("output", [ident(c.name)], [
      attr("description", str(c.kind === "instance" ? "Instance ID" : c.kind === "parameter" ? "Parameter name" : `${KIND_INFO[c.kind].label}: its ${HAS_ADDRESS[c.kind] ?? "name"}`)),
      attr("value", c.kind === "instance" ? `${ref(c)}.id` : c.kind === "parameter" ? `${ref(c)}.name` : addressOf(c)),
    ]),
  );

  return [
    { name: "main.tf", text: hcl([...head, ...dataItems, ...network, ...sections.flat()]) },
    { name: "outputs.tf", text: hcl(outputs) },
    { name: "README.md", text: readme(design) },
    { name: "design.json", text: designJson(design) },
    { name: ".gitignore", text: ".terraform/\n*.tfstate\n*.tfstate.*\n.build/\n" },
  ];
}

function header(design: TDesign, { archive }: { archive: boolean }): THclItem[] {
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
      block("dynamic", ["endpoints"], [attr("for_each", "local.on_emulator ? [local.emulator] : []"), block("content", [], SERVICES.map((s) => attr(s, "endpoints.value")))]),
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
    design.components.some((c) => c.kind === "function" && c.options.inVpc) ? "- **Functions in the VPC** reach other AWS services in the emulator; on AWS they need a NAT gateway or VPC endpoints, which this doesn't make." : "",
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
