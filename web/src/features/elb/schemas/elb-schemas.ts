import { z } from "zod";

const arnSchema = (kind: string, what: string) =>
  z.object({
    arn: z.string({ error: "arn is required" }).regex(new RegExp(`^arn:aws:elasticloadbalancing:[a-z0-9-]+:\\d{12}:${kind}/[A-Za-z0-9-]+/[0-9a-f]{16}$`), `Not a ${what} ARN`),
  });

/** ARNs contain "/" and ":", so they travel as ?arn=. */
export const loadBalancerArnSchema = arnSchema("loadbalancer/(app|net|gwy)", "load balancer");
export const targetGroupArnSchema = arnSchema("targetgroup", "target group");

const vpc = z.string().regex(/^vpc-[0-9a-f]{8,17}$/, "Not a VPC ID").optional();
export const loadBalancersQuerySchema = z.object({ vpc });
export const targetGroupsQuerySchema = z.object({ vpc, instance: z.string().regex(/^i-[0-9a-f]{8,17}$/, "Not an instance ID").optional() });
