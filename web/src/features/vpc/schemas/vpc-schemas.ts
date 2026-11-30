import { z } from "zod";

import { formatCidr, parseCidr } from "../cidr";

const cidr = (min: number, max: number) =>
  z
    .string()
    .trim()
    .refine((c) => parseCidr(c) !== null, "Enter an IPv4 CIDR, such as 10.0.0.0/16")
    .refine((c) => {
      const parsed = parseCidr(c);
      return !parsed || (parsed.prefix >= min && parsed.prefix <= max);
    }, `The size must be between /${min} and /${max}`)
    .transform((c) => {
      const parsed = parseCidr(c);
      return parsed ? formatCidr(parsed) : c;
    });

const nameSchema = z.string().trim().max(256, "At most 256 characters").default("");

export const createVpcSchema = z
  .object({ name: nameSchema, cidr: cidr(16, 28), template: z.enum(["none", "three-tier"]).default("none") })
  .refine((v) => v.template === "none" || (parseCidr(v.cidr)?.prefix ?? 0) <= 24, {
    message: "The 3-tier template needs /24 or larger, to fit six subnets",
    path: ["cidr"],
  });
export type TCreateVpcValues = z.input<typeof createVpcSchema>;
export type TCreateVpcBody = z.output<typeof createVpcSchema>;

export const createSubnetSchema = z.object({
  name: nameSchema,
  cidr: cidr(16, 28),
  /** Empty: the emulator picks one. */
  availabilityZone: z.string().trim().max(32).default(""),
  autoAssignPublicIp: z.boolean().default(false),
});
export type TCreateSubnetValues = z.input<typeof createSubnetSchema>;
export type TCreateSubnetBody = z.output<typeof createSubnetSchema>;

export const createRouteTableSchema = z.object({ name: nameSchema });

export const createRouteSchema = z.object({
  destination: cidr(0, 32),
  target: z.string().regex(/^(igw|nat)-[0-9a-z]+$/, "Choose an internet or NAT gateway"),
});
export type TCreateRouteBody = z.output<typeof createRouteSchema>;

export const setRouteTableSchema = z.object({
  /** Null: use the VPC's main route table. */
  routeTableId: z.string().regex(/^rtb-[0-9a-z]+$/, "Choose a route table").nullable(),
});

export const createGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name")
    .max(255, "At most 255 characters")
    .regex(/^[A-Za-z0-9 ._\-:/()#,@[\]+=&;{}!$*]+$/, "Use letters, digits, spaces and ._-:/()#,@[]+=&;{}!$*")
    .refine((n) => !n.startsWith("sg-"), "A name can't start with sg-"),
  description: z.string().trim().min(1, "Enter a description").max(255, "At most 255 characters"),
});
export type TCreateGroupBody = z.output<typeof createGroupSchema>;

const port = z.number().int().min(0, "Ports: 0–65535").max(65535, "Ports: 0–65535");
export const createRuleSchema = z
  .object({
    direction: z.enum(["inbound", "outbound"]),
    protocol: z.enum(["tcp", "udp", "icmp", "all"]),
    /** Only for tcp and udp. */
    fromPort: port.optional(),
    toPort: port.optional(),
    /** An IPv4 CIDR or a security group ID. */
    peer: z
      .string()
      .trim()
      .refine((p) => /^sg-[0-9a-z]+$/.test(p) || parseCidr(p) !== null, "Enter an IPv4 CIDR or a security group ID"),
    description: z.string().trim().max(255, "At most 255 characters").default(""),
  })
  .superRefine((r, ctx) => {
    if (r.protocol !== "tcp" && r.protocol !== "udp") return;
    if (r.fromPort === undefined || r.toPort === undefined) ctx.addIssue({ code: "custom", message: "Enter a port range", path: ["fromPort"] });
    else if (r.fromPort > r.toPort) ctx.addIssue({ code: "custom", message: "The first port can't be above the last", path: ["fromPort"] });
  });
export type TCreateRuleBody = z.output<typeof createRuleSchema>;

// --- Paths and query strings

const id = (prefix: string) => z.object({ id: z.string().regex(new RegExp(`^${prefix}-[0-9a-z]+$`), `Not a ${prefix} ID`) });
export const vpcParamSchema = id("vpc");
export const subnetParamSchema = id("subnet");
export const routeTableParamSchema = id("rtb");
export const groupParamSchema = id("sg");
export const ruleParamSchema = groupParamSchema.extend({ ruleId: z.string().regex(/^sgr-[0-9a-z]+$/, "Not a sgr ID") });
export const directionQuerySchema = z.object({ direction: z.enum(["inbound", "outbound"], { error: "direction is required" }) });
export const destinationQuerySchema = z.object({ destination: z.string({ error: "destination is required" }).min(1, "destination is required").max(64) });
