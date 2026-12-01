import "server-only";

import { paginateDescribeSecurityGroups, paginateDescribeVpcs } from "@aws-sdk/client-ec2";

import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

import { subnetGroups } from "./clusters";
import { fieldError } from "./errors";

type TNetworkChoice = { subnetGroup: string; securityGroupIds: string[] };

/**
 * The emulator accepts security groups that don't exist or belong to another VPC, and without any it names one that
 * doesn't exist. AWS refuses the first two and takes the VPC's default group, so both are done here.
 */
export async function networkOf({ subnetGroup, securityGroupIds }: TNetworkChoice): Promise<{ subnetGroup: string | undefined; securityGroupIds: string[] }> {
  const { ec2 } = await getClients();
  let vpcId: string | undefined;
  if (subnetGroup) {
    const group = (await subnetGroups()).find((g) => g.DBSubnetGroupName === subnetGroup);
    if (!group) throw fieldError("subnetGroup", "The subnet group does not exist");
    vpcId = group.VpcId;
  } else {
    vpcId = (await collect(paginateDescribeVpcs({ client: ec2 }, {}), (p) => p.Vpcs)).find((v) => v.IsDefault)?.VpcId;
    if (!vpcId) throw fieldError("subnetGroup", "There is no default VPC: choose a subnet group");
  }
  const groups = await collect(paginateDescribeSecurityGroups({ client: ec2 }, { Filters: [{ Name: "vpc-id", Values: [vpcId ?? ""] }] }), (p) => p.SecurityGroups);
  if (securityGroupIds.some((id) => !groups.some((g) => g.GroupId === id))) throw fieldError("securityGroupIds", "Choose security groups of the subnet group's VPC");
  const own = groups.filter((g) => g.GroupName === "default").map((g) => g.GroupId ?? "");
  return { subnetGroup: subnetGroup || undefined, securityGroupIds: securityGroupIds.length ? securityGroupIds : own };
}
