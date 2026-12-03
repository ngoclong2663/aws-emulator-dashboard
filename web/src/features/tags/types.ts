export type TTagValueCount = { value: string; count: number };
export type TTagSummary = { key: string; values: TTagValueCount[] };

/** A resource with the chosen tag. `service`, `type` and `id` come from its ARN. */
export type TTaggedResource = {
  arn: string;
  service: string;
  type: string;
  id: string;
  /** The `Name` tag, or a name from the ID. */
  name: string;
  /** For VPCs, subnets, security groups, route tables, internet gateways, instances, load balancers, target groups and databases. */
  vpcId: string | null;
  tags: Record<string, string>;
};
