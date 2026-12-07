import { z } from "zod";

const zoneId = z.string().regex(/^Z[A-Z0-9]{1,32}$/, "Not a hosted zone ID");
const healthCheckId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "Not a health check ID");
/** A DNS name, with or without its trailing dot; "*" only as the first label. */
const dnsName = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(254, "At most 253 characters")
  .regex(/^(\*\.)?([A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.)*[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.?$/, "Letters, digits, hyphens and dots, such as www.example.com");

/** An alias target's DNS name; the emulator names a distribution or load balancer 127.0.0.1:<port>. */
const aliasName = z
  .string()
  .trim()
  .min(1, "Choose a target")
  .max(254, "At most 253 characters")
  .regex(/^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,252})(:\d{1,5})?\.?$/, "A DNS name, such as d111111abcdef8.cloudfront.net");

export const RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV", "CAA", "PTR"] as const;
export const POLICIES = ["simple", "weighted", "failover", "latency", "geolocation", "multivalue"] as const;

export const zoneQuerySchema = z.object({ id: zoneId });
export const healthCheckQuerySchema = z.object({ id: healthCheckId });

export const testSchema = z.object({
  zoneId,
  name: dnsName,
  type: z.enum(["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "SRV", "CAA", "PTR"]),
  /** ISO 3166 alpha-2: where the viewer is, for geolocation. */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/, "Two capital letters, such as DE")
    .optional(),
  /** The Region nearest the viewer, for latency. */
  region: z
    .string()
    .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "A Region, such as eu-central-1")
    .optional(),
});
export type TTestBody = z.output<typeof testSchema>;

const ipv4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const ipv6 = /^[0-9A-Fa-f:.]{2,45}$/;

export const recordSchema = z
  .object({
    name: dnsName,
    type: z.enum(RECORD_TYPES),
    /** Seconds; not for an alias. */
    ttl: z.number().int().min(0, "At least 0").max(2147483647, "Too large").optional(),
    values: z.array(z.string().trim().min(1, "Enter a value").max(4000, "At most 4,000 characters")).max(100, "At most 100 values").default([]),
    alias: z.object({ dnsName: aliasName, zoneId: z.string().regex(/^Z[A-Z0-9]{1,32}$/, "Not a hosted zone ID"), evaluateHealth: z.boolean().default(false) }).optional(),
    policy: z.enum(POLICIES).default("simple"),
    setId: z.string().trim().min(1, "Enter a record ID").max(128, "At most 128 characters").optional(),
    weight: z.number().int().min(0, "0 to 255").max(255, "0 to 255").optional(),
    region: z
      .string()
      .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "A Region, such as eu-central-1")
      .optional(),
    failover: z.enum(["PRIMARY", "SECONDARY"]).optional(),
    /** A country ("DE"), a US state ("US-CA"), a continent ("continent EU") or the default ("*"). */
    location: z
      .string()
      .regex(/^(\*|[A-Z]{2}|US-[A-Z]{2}|continent (AF|AN|AS|EU|NA|OC|SA))$/, "A country (DE), a US state (US-CA), a continent (continent EU) or * for the default")
      .optional(),
    healthCheckId: healthCheckId.optional(),
  })
  .refine((r) => Boolean(r.alias) || r.values.length > 0, { message: "Enter at least one value, or choose an alias target", path: ["values"] })
  .refine((r) => !r.alias || r.values.length === 0, { message: "An alias has no values of its own", path: ["values"] })
  .refine((r) => Boolean(r.alias) || r.ttl !== undefined, { message: "Enter a TTL", path: ["ttl"] })
  .refine((r) => !r.alias || (r.type !== "MX" && r.type !== "NS" && r.type !== "SRV" && r.type !== "PTR" && r.type !== "CAA"), { message: "An alias can be A, AAAA, CNAME or TXT", path: ["type"] })
  .refine((r) => r.type !== "A" || r.values.every((v) => ipv4.test(v)), { message: "An A record holds IPv4 addresses, such as 192.0.2.1", path: ["values"] })
  .refine((r) => r.type !== "AAAA" || r.values.every((v) => ipv6.test(v) && v.includes(":")), { message: "An AAAA record holds IPv6 addresses, such as 2001:db8::1", path: ["values"] })
  .refine((r) => r.type !== "CNAME" || r.values.length <= 1, { message: "A CNAME holds one name", path: ["values"] })
  .refine((r) => r.policy === "simple" || Boolean(r.setId), { message: "Records with a routing policy need a record ID", path: ["setId"] })
  .refine((r) => r.policy !== "simple" || !r.setId, { message: "A simple record has no record ID", path: ["setId"] })
  .refine((r) => r.policy !== "weighted" || r.weight !== undefined, { message: "Enter a weight", path: ["weight"] })
  .refine((r) => r.policy !== "latency" || Boolean(r.region), { message: "Choose a Region", path: ["region"] })
  .refine((r) => r.policy !== "failover" || Boolean(r.failover), { message: "Choose primary or secondary", path: ["failover"] })
  .refine((r) => r.policy !== "geolocation" || Boolean(r.location), { message: "Choose a location", path: ["location"] })
  .refine((r) => r.policy !== "multivalue" || !r.alias, { message: "A multivalue answer record can't be an alias", path: ["alias"] });
export type TRecordInput = z.output<typeof recordSchema>;

/** One batch: the old record out and the new one in, so an edit is all or nothing. */
export const changeSchema = z
  .object({ zoneId, remove: recordSchema.optional(), put: recordSchema.optional() })
  .refine((c) => Boolean(c.remove) || Boolean(c.put), { message: "Nothing to change" });
export type TChangeBody = z.output<typeof changeSchema>;

export const healthCheckCreateSchema = z
  .object({
    name: z.string().trim().max(255, "At most 255 characters").optional(),
    type: z.enum(["HTTP", "HTTPS", "TCP", "CALCULATED"]),
    ip: z.string().trim().regex(ipv4, "An IPv4 address, such as 192.0.2.1").optional(),
    domain: dnsName.optional(),
    port: z.number().int().min(1, "1 to 65535").max(65535, "1 to 65535").optional(),
    path: z
      .string()
      .trim()
      .regex(/^\/\S{0,254}$/, "Starts with /, such as /health")
      .optional(),
    /** Seconds between checks. */
    interval: z.union([z.literal(10), z.literal(30)]).default(30),
    failureThreshold: z.number().int().min(1, "1 to 10").max(10, "1 to 10").default(3),
    children: z.array(healthCheckId).max(256, "At most 256").default([]),
    healthThreshold: z.number().int().min(0, "At least 0").max(256, "At most 256").optional(),
    inverted: z.boolean().default(false),
  })
  .refine((h) => h.type === "CALCULATED" || Boolean(h.ip) || Boolean(h.domain), { message: "Enter an IP address or a domain name", path: ["ip"] })
  .refine((h) => h.type !== "CALCULATED" || h.children.length > 0, { message: "Choose at least one health check", path: ["children"] })
  .refine((h) => h.type !== "CALCULATED" || (h.healthThreshold ?? 0) <= h.children.length, { message: "At most the number of checks chosen", path: ["healthThreshold"] })
  .refine((h) => h.type !== "TCP" || !h.path, { message: "A TCP check has no path", path: ["path"] });
export type THealthCheckCreate = z.output<typeof healthCheckCreateSchema>;

const wholeNumber = (message: string) => z.string().trim().regex(/^\d*$/, message);

/**
 * The record dialog's fields, all text as typed, turned into what the API takes. Errors keep the API's field
 * names (values, ttl, setId, weight, region, failover, location), and an alias target's under "alias".
 */
export const recordFormSchema = z
  .object({
    name: z.string(),
    type: z.enum(RECORD_TYPES),
    useAlias: z.boolean(),
    /** "dnsName zoneId" of the chosen target. */
    aliasTarget: z.string(),
    evaluateHealth: z.boolean(),
    values: z.string(),
    ttl: wholeNumber("Whole seconds, such as 300"),
    policy: z.enum(POLICIES),
    setId: z.string(),
    weight: wholeNumber("0 to 255"),
    region: z.string(),
    failover: z.enum(["", "PRIMARY", "SECONDARY"]),
    location: z.string(),
    healthCheckId: z.string(),
  })
  .transform((f): z.input<typeof recordSchema> => {
    const [dnsName = "", zoneId = ""] = f.aliasTarget.split(" ");
    const policy = f.policy;
    return {
      name: f.name.trim(),
      type: f.type,
      ttl: f.useAlias || f.ttl.trim() === "" ? undefined : Number(f.ttl),
      values: f.useAlias ? [] : f.values.split("\n").map((v) => v.trim()).filter(Boolean),
      alias: f.useAlias ? { dnsName, zoneId, evaluateHealth: f.evaluateHealth } : undefined,
      policy,
      setId: policy === "simple" ? undefined : f.setId.trim() || undefined,
      weight: policy === "weighted" && f.weight.trim() !== "" ? Number(f.weight) : undefined,
      region: policy === "latency" ? f.region || undefined : undefined,
      failover: policy === "failover" ? f.failover || undefined : undefined,
      location: policy === "geolocation" ? f.location || undefined : undefined,
      healthCheckId: f.healthCheckId || undefined,
    };
  })
  .pipe(recordSchema);
export type TRecordForm = z.input<typeof recordFormSchema>;

/** The create-health-check dialog's fields, as typed. */
export const healthCheckFormSchema = z
  .object({
    name: z.string(),
    type: z.enum(["HTTP", "HTTPS", "TCP", "CALCULATED"]),
    host: z.string(),
    port: wholeNumber("1 to 65535"),
    path: z.string(),
    interval: z.enum(["10", "30"]),
    failureThreshold: wholeNumber("1 to 10"),
    children: z.array(z.string()),
    healthThreshold: wholeNumber("At least 0"),
    inverted: z.boolean(),
  })
  .transform((f): z.input<typeof healthCheckCreateSchema> => {
    const host = f.host.trim();
    const calculated = f.type === "CALCULATED";
    const isIp = /^[\d.]+$/.test(host);
    return {
      name: f.name.trim() || undefined,
      type: f.type,
      ip: !calculated && isIp && host ? host : undefined,
      domain: !calculated && !isIp && host ? host : undefined,
      port: !calculated && f.port.trim() ? Number(f.port) : undefined,
      path: !calculated && f.type !== "TCP" && f.path.trim() ? f.path.trim() : undefined,
      interval: f.interval === "10" ? (10 as const) : (30 as const),
      failureThreshold: f.failureThreshold.trim() ? Number(f.failureThreshold) : 3,
      children: calculated ? f.children : [],
      healthThreshold: calculated && f.healthThreshold.trim() ? Number(f.healthThreshold) : undefined,
      inverted: f.inverted,
    };
  })
  .pipe(healthCheckCreateSchema);
export type THealthCheckForm = z.input<typeof healthCheckFormSchema>;

/** The record test's fields; the zone and the viewer's nearest Region are added when it is sent. */
export const testFormSchema = testSchema.pick({ name: true, type: true }).extend({ country: z.string().regex(/^[A-Z]{2}$/, "Choose where the viewer is") });
export type TTestForm = z.input<typeof testFormSchema>;
