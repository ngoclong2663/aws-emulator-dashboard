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

/** A tagged resource in the diagram: where it sits, without its tags. */
export type TDiagramNode = Omit<TTaggedResource, "tags"> & {
  /** The subnets an instance, load balancer, database, cache or function in a VPC is in. Sorted. */
  subnetIds: string[];
  /** A subnet's Availability Zone. */
  zone: string | null;
  /** A subnet's route table sends traffic to an internet gateway. */
  public: boolean | null;
};

/**
 * listener: load balancer → target group (label "HTTP :80"). target: target group → its targets, rule → its targets.
 * trigger: queue or stream → function (event source mapping). rule: event bus → rule. network: a security group rule lets one reach the other ("TCP 5432").
 */
export type TDiagramLinkKind = "listener" | "target" | "trigger" | "rule" | "network";
export type TDiagramLink = { from: string; to: string; kind: TDiagramLinkKind; label: string };
export type TTagDiagram = { nodes: TDiagramNode[]; links: TDiagramLink[] };
