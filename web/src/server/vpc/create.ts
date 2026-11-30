import "server-only";

import {
  AllocateAddressCommand,
  AssociateRouteTableCommand,
  AttachInternetGatewayCommand,
  CreateInternetGatewayCommand,
  CreateNatGatewayCommand,
  CreateRouteCommand,
  CreateRouteTableCommand,
  CreateSubnetCommand,
  CreateVpcCommand,
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  ModifySubnetAttributeCommand,
  ModifyVpcAttributeCommand,
} from "@aws-sdk/client-ec2";

import { splitCidr } from "@/features/vpc/cidr";
import type { TCreateSubnetBody, TCreateVpcBody } from "@/features/vpc/schemas/vpc-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { nameTag, waitFor } from "./shared";
import { describeVpc, listZones } from "./topology";

export async function createSubnet(vpcId: string, body: TCreateSubnetBody): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  const out = await ec2.send(
    new CreateSubnetCommand({
      VpcId: vpcId,
      CidrBlock: body.cidr,
      AvailabilityZone: body.availabilityZone || undefined,
      TagSpecifications: nameTag("subnet", body.name),
    }),
  );
  const id = out.Subnet?.SubnetId ?? "";
  if (body.autoAssignPublicIp) await ec2.send(new ModifySubnetAttributeCommand({ SubnetId: id, MapPublicIpOnLaunch: { Value: true } }));
  return { id };
}

export async function createRouteTable(vpcId: string, name: string): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new CreateRouteTableCommand({ VpcId: vpcId, TagSpecifications: nameTag("route-table", name) }));
  return { id: out.RouteTable?.RouteTableId ?? "" };
}

/** Creates a gateway and attaches it. A VPC takes one, so this is checked before creating anything. */
export async function createInternetGateway(vpcId: string, name: string): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  await describeVpc(vpcId);
  const attached = await ec2.send(new DescribeInternetGatewaysCommand({ Filters: [{ Name: "attachment.vpc-id", Values: [vpcId] }] }));
  if (attached.InternetGateways?.length) throw new ApiError(409, "ALREADY_ASSOCIATED", "The VPC already has an internet gateway");
  const out = await ec2.send(new CreateInternetGatewayCommand({ TagSpecifications: nameTag("internet-gateway", name) }));
  const id = out.InternetGateway?.InternetGatewayId ?? "";
  await ec2.send(new AttachInternetGatewayCommand({ VpcId: vpcId, InternetGatewayId: id }));
  return { id };
}

/** 2 zones × public, private and isolated subnets, an internet gateway, one NAT gateway and a route table per tier. */
async function buildThreeTier(vpcId: string, name: string, cidr: string): Promise<void> {
  const { ec2 } = await getClients();
  const label = (suffix: string) => (name ? `${name}-${suffix}` : suffix);
  const zones = (await listZones()).slice(0, 2).map((z) => z.name);
  const blocks = splitCidr(cidr, 4, 6);
  const tiers = ["public", "private", "isolated"] as const;

  await ec2.send(new ModifyVpcAttributeCommand({ VpcId: vpcId, EnableDnsHostnames: { Value: true } }));
  const gateway = await createInternetGateway(vpcId, label("igw"));
  const subnets: Record<(typeof tiers)[number], string[]> = { public: [], private: [], isolated: [] };
  for (const [t, tier] of tiers.entries()) {
    for (const [z, zone] of zones.entries()) {
      const subnet = await createSubnet(vpcId, {
        name: label(`${tier}-${zone.slice(-1)}`),
        cidr: blocks[t * 2 + z],
        availabilityZone: zone,
        autoAssignPublicIp: tier === "public",
      });
      subnets[tier].push(subnet.id);
    }
  }
  const address = await ec2.send(new AllocateAddressCommand({ Domain: "vpc", TagSpecifications: nameTag("elastic-ip", label("nat")) }));
  const nat = await ec2.send(
    new CreateNatGatewayCommand({ SubnetId: subnets.public[0], AllocationId: address.AllocationId, TagSpecifications: nameTag("natgateway", label("nat")) }),
  );
  const natId = nat.NatGateway?.NatGatewayId ?? "";
  await waitFor(async () => (await ec2.send(new DescribeNatGatewaysCommand({ NatGatewayIds: [natId] }))).NatGateways?.[0]?.State === "available");

  for (const tier of tiers) {
    const table = await createRouteTable(vpcId, label(tier));
    for (const subnetId of subnets[tier]) await ec2.send(new AssociateRouteTableCommand({ RouteTableId: table.id, SubnetId: subnetId }));
    const route = { RouteTableId: table.id, DestinationCidrBlock: "0.0.0.0/0" };
    if (tier === "public") await ec2.send(new CreateRouteCommand({ ...route, GatewayId: gateway.id }));
    if (tier === "private") await ec2.send(new CreateRouteCommand({ ...route, NatGatewayId: natId }));
  }
}

export async function createVpc(body: TCreateVpcBody): Promise<{ id: string }> {
  const { ec2 } = await getClients();
  const out = await ec2.send(new CreateVpcCommand({ CidrBlock: body.cidr, TagSpecifications: nameTag("vpc", body.name) }));
  const id = out.Vpc?.VpcId ?? "";
  if (body.template === "three-tier") await buildThreeTier(id, body.name, body.cidr);
  return { id };
}
