/**
 * Designs to start from: each is built for the name and region the user picks, so its components
 * are named after the design (and become its Terraform's resource names).
 */
import { DESIGN_VERSION, type TComponent, type TConnection, type TDesign } from "./design";

/**
 * `${design}-${suffix}`, at most `max` characters: the design's part is cut to fit, never the
 * suffix, and never leaves a dash before it.
 */
export function fitName(design: string, suffix: string, max = 48): string {
  const room = max - suffix.length - 1;
  const head = design.length <= room ? design : design.slice(0, room).replace(/-+$/u, "");
  return `${head}-${suffix}`;
}

type TBuilt = { components: TComponent[]; connections: TConnection[] };

export type TTemplate = { id: string; label: string; description: string; build: (name: string) => TBuilt };

/** The tf-demo stack (infra/terraform-example): a web tier, a cache, queues, a function, an event bus. */
const tfDemo = (n: string): TBuilt => ({
  components: [
    { id: "lb", kind: "balancer", name: fitName(n, "web", 32), options: { scheme: "internet-facing", port: 80, targetPort: 80 } },
    { id: "web", kind: "instance", name: fitName(n, "web-1"), options: { instanceType: "t3.micro", volumeGb: 8, volumeType: "gp3", public: true, zone: "a", appPort: 8080 } },
    { id: "db", kind: "database", name: fitName(n, "db"), options: { engine: "postgres", instanceClass: "db.t3.micro", storageGb: 20, multiAz: false } },
    { id: "cache", kind: "cache", name: fitName(n, "cache", 40), options: { engine: "valkey", nodeType: "cache.t3.micro", nodes: 2 } },
    { id: "assets", kind: "bucket", name: fitName(n, "assets"), options: { versioning: false } },
    { id: "orders", kind: "table", name: fitName(n, "orders"), options: { partitionKey: "id", sortKey: "", billing: "on-demand", read: 5, write: 5 } },
    { id: "bus", kind: "bus", name: fitName(n, "events"), options: { source: n } },
    { id: "jobs", kind: "queue", name: fitName(n, "jobs"), options: { fifo: false, deadLetter: false } },
    { id: "work", kind: "queue", name: fitName(n, "work"), options: { fifo: false, deadLetter: false } },
    { id: "worker", kind: "function", name: fitName(n, "worker"), options: { runtime: "python3.13", memoryMb: 128, inVpc: false } },
    { id: "db-host", kind: "parameter", name: fitName(n, "db-host"), options: { path: `/${n}/db/host`, refersTo: "db", value: "" } },
    { id: "cache-url", kind: "parameter", name: fitName(n, "cache-url"), options: { path: `/${n}/cache/url`, refersTo: "cache", value: "" } },
    { id: "api-url", kind: "parameter", name: fitName(n, "api-url"), options: { path: `/${n}/api-url`, refersTo: "lb", value: "" } },
  ],
  connections: [
    { from: "lb", to: "web" },
    { from: "web", to: "db" },
    { from: "web", to: "cache" },
    { from: "bus", to: "jobs" },
    { from: "bus", to: "worker" },
    { from: "work", to: "worker" },
  ],
});

/** Two instances behind a load balancer, with PostgreSQL, Valkey and the settings they read. */
const webApp = (n: string): TBuilt => {
  const web = ["web-1", "web-2"];
  return {
    components: [
      { id: "lb", kind: "balancer", name: fitName(n, "lb", 32), options: { scheme: "internet-facing", port: 80, targetPort: 8080 } },
      // One in each zone: the site stays up when a zone fails.
      ...web.map((id, i): TComponent => ({ id, kind: "instance", name: fitName(n, id), options: { instanceType: "t3.small", volumeGb: 20, volumeType: "gp3", public: true, appPort: 8080, zone: i === 0 ? "a" : "b" } })),
      { id: "db", kind: "database", name: fitName(n, "db"), options: { engine: "postgres", instanceClass: "db.t3.micro", storageGb: 20, multiAz: false } },
      { id: "cache", kind: "cache", name: fitName(n, "cache", 40), options: { engine: "valkey", nodeType: "cache.t3.micro", nodes: 1 } },
      { id: "db-host", kind: "parameter", name: fitName(n, "db-host"), options: { path: `/${n}/db/host`, refersTo: "db", value: "" } },
      { id: "cache-url", kind: "parameter", name: fitName(n, "cache-url"), options: { path: `/${n}/cache/url`, refersTo: "cache", value: "" } },
      { id: "session-key", kind: "secret", name: fitName(n, "session-key"), options: {} },
    ],
    connections: [
      ...web.map((to) => ({ from: "lb", to })),
      ...web.flatMap((from) => ["db", "cache", "db-host", "cache-url", "session-key"].map((to) => ({ from, to }))),
    ],
  };
};

/** A queue whose messages a function works through, writing to a table; failures go to a dead-letter queue. */
const queueWorker = (n: string): TBuilt => ({
  components: [
    { id: "jobs", kind: "queue", name: fitName(n, "jobs"), options: { fifo: false, deadLetter: true } },
    { id: "worker", kind: "function", name: fitName(n, "worker"), options: { runtime: "python3.13", memoryMb: 256, inVpc: false } },
    { id: "results", kind: "table", name: fitName(n, "results"), options: { partitionKey: "jobId", sortKey: "", billing: "on-demand", read: 5, write: 5 } },
  ],
  connections: [
    { from: "jobs", to: "worker" },
    { from: "worker", to: "results" },
  ],
});

/** A function puts events on a bus; rules send them to two functions and an audit queue. */
const eventDriven = (n: string): TBuilt => ({
  components: [
    { id: "publisher", kind: "function", name: fitName(n, "publisher"), options: { runtime: "nodejs22.x", memoryMb: 128, inVpc: false } },
    { id: "bus", kind: "bus", name: fitName(n, "events"), options: { source: `${n}.orders` } },
    { id: "billing", kind: "function", name: fitName(n, "billing"), options: { runtime: "nodejs22.x", memoryMb: 128, inVpc: false } },
    { id: "notify", kind: "function", name: fitName(n, "notify"), options: { runtime: "nodejs22.x", memoryMb: 128, inVpc: false } },
    { id: "audit", kind: "queue", name: fitName(n, "audit"), options: { fifo: false, deadLetter: false } },
  ],
  connections: [
    { from: "publisher", to: "bus" },
    { from: "bus", to: "billing" },
    { from: "bus", to: "notify" },
    { from: "bus", to: "audit" },
  ],
});

export const TEMPLATES: TTemplate[] = [
  { id: "web-app", label: "Web app", description: "A load balancer, two instances, PostgreSQL, Valkey, and the settings and secret the instances read.", build: webApp },
  { id: "queue-worker", label: "Queue worker", description: "A queue with a dead-letter queue, a function that works through it, and a table it writes to.", build: queueWorker },
  { id: "event-driven", label: "Event driven", description: "A function puts events on a bus; rules send them to two functions and an audit queue.", build: eventDriven },
  { id: "tf-demo", label: "tf-demo stack", description: "infra/terraform-example as a design: a load balancer, an instance, PostgreSQL, Valkey, a bucket, a table, queues, a function, an event bus.", build: tfDemo },
];

export const TEMPLATE_IDS = ["empty", ...TEMPLATES.map((t) => t.id)] as const;

/** A design from a template ("empty": no components). */
export function designFromTemplate(templateId: string, name: string, region: TDesign["region"]): TDesign {
  const built = TEMPLATES.find((t) => t.id === templateId)?.build(name) ?? { components: [], connections: [] };
  return { version: DESIGN_VERSION, name, region, ...built };
}
