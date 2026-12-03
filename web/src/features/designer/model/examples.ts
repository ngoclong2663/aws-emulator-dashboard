import { DESIGN_VERSION, type TDesign } from "./design";

/** The tf-demo stack (infra/terraform-example) as a design, under another name so it never meets the applied one. */
export const EXAMPLE_DESIGN: TDesign = {
  version: DESIGN_VERSION,
  name: "shop",
  region: "us-east-1",
  components: [
    { id: "lb", kind: "balancer", name: "shop-web", options: { scheme: "internet-facing", port: 80, targetPort: 80 } },
    { id: "web", kind: "instance", name: "shop-web-1", options: { instanceType: "t3.micro", volumeGb: 8, volumeType: "gp3", public: true } },
    { id: "db", kind: "database", name: "shop-db", options: { engine: "postgres", instanceClass: "db.t3.micro", storageGb: 20, multiAz: false } },
    { id: "cache", kind: "cache", name: "shop-cache", options: { engine: "valkey", nodeType: "cache.t3.micro", nodes: 2 } },
    { id: "assets", kind: "bucket", name: "shop-assets", options: { versioning: false } },
    { id: "orders", kind: "table", name: "shop-orders", options: { partitionKey: "id", sortKey: "", billing: "on-demand", read: 5, write: 5 } },
    { id: "bus", kind: "bus", name: "shop-events", options: { source: "shop" } },
    { id: "jobs", kind: "queue", name: "shop-jobs", options: { fifo: false, deadLetter: false } },
    { id: "work", kind: "queue", name: "shop-work", options: { fifo: false, deadLetter: false } },
    { id: "worker", kind: "function", name: "shop-worker", options: { runtime: "python3.13", memoryMb: 128, inVpc: false } },
    { id: "db-host", kind: "parameter", name: "shop-db-host", options: { path: "/shop/db/host", refersTo: "db", value: "" } },
    { id: "cache-url", kind: "parameter", name: "shop-cache-url", options: { path: "/shop/cache/url", refersTo: "cache", value: "" } },
    { id: "api-url", kind: "parameter", name: "shop-api-url", options: { path: "/shop/api-url", refersTo: "lb", value: "" } },
  ],
  connections: [
    { from: "lb", to: "web" },
    { from: "web", to: "db" },
    { from: "web", to: "cache" },
    { from: "bus", to: "jobs" },
    { from: "bus", to: "worker" },
    { from: "work", to: "worker" },
  ],
};
