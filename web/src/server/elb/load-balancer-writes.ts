import "server-only";

import { CreateLoadBalancerCommand, DeleteLoadBalancerCommand, ModifyLoadBalancerAttributesCommand } from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TCreateLoadBalancerBody } from "@/features/elb/schemas/elb-schemas";
import { getClients } from "@/server/emulator/clients";

import { conflict, explained } from "./errors";
import { createListener } from "./listener-writes";
import { findLoadBalancer, getLoadBalancer, listLoadBalancers } from "./load-balancers";

/** With its first listener: if that fails, the load balancer goes too, so the form can simply be sent again. */
export async function createLoadBalancer(body: TCreateLoadBalancerBody): Promise<{ arn: string }> {
  const { elb } = await getClients();
  // An identical one would be returned as if it were new.
  if ((await listLoadBalancers()).some((l) => l.name === body.name)) throw conflict("LOAD_BALANCER_ALREADY_EXISTS", "A load balancer with this name already exists");
  const out = await explained(
    elb.send(
      new CreateLoadBalancerCommand({
        Name: body.name,
        Type: body.type,
        Scheme: body.scheme,
        Subnets: body.subnetIds,
        SecurityGroups: body.securityGroupIds.length ? body.securityGroupIds : undefined,
      }),
    ),
  );
  const arn = out.LoadBalancers?.[0]?.LoadBalancerArn ?? "";
  try {
    await createListener({ loadBalancerArn: arn, port: body.port, action: body.action });
  } catch (err) {
    await elb.send(new DeleteLoadBalancerCommand({ LoadBalancerArn: arn }));
    throw err;
  }
  return { arn };
}

export async function setProtection(arn: string, enabled: boolean): Promise<void> {
  const { elb } = await getClients();
  await findLoadBalancer(arn);
  await elb.send(new ModifyLoadBalancerAttributesCommand({ LoadBalancerArn: arn, Attributes: [{ Key: "deletion_protection.enabled", Value: String(enabled) }] }));
}

/** Its listeners and rules go with it. Deleting a missing one succeeds, so it is looked up first. */
export async function deleteLoadBalancer(arn: string): Promise<void> {
  const { elb } = await getClients();
  const { deletionProtection } = await getLoadBalancer(arn);
  if (deletionProtection) throw conflict("DELETION_PROTECTED", "The load balancer has deletion protection. Turn it off first.");
  await elb.send(new DeleteLoadBalancerCommand({ LoadBalancerArn: arn }));
}
