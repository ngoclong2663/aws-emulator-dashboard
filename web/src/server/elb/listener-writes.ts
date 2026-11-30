import "server-only";

import {
  CreateListenerCommand,
  DeleteListenerCommand,
  DescribeListenersCommand,
  DescribeTargetGroupsCommand,
  ModifyListenerCommand,
  paginateDescribeListeners,
  type Action,
  type Listener,
  type LoadBalancer,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import { isPlainForward, networkActionMessage, redirectsToItself, type TActionBody, type TCreateListenerBody, type TUpdateListenerBody } from "@/features/elb/schemas/elb-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { conflict, explained, fieldError } from "./errors";
import { findLoadBalancer } from "./load-balancers";

export function toAction(a: TActionBody, stickiness?: Action): Action {
  if (a.type === "redirect") {
    return {
      Type: "redirect",
      RedirectConfig: { Protocol: a.protocol, Host: a.host, Port: a.port, Path: a.path, Query: a.query, StatusCode: a.statusCode === "301" ? "HTTP_301" : "HTTP_302" },
    };
  }
  if (a.type === "fixed-response") {
    return { Type: "fixed-response", FixedResponseConfig: { StatusCode: a.statusCode, ContentType: a.contentType, MessageBody: a.body } };
  }
  const TargetGroupStickinessConfig = stickiness?.ForwardConfig?.TargetGroupStickinessConfig;
  return {
    Type: "forward",
    ForwardConfig: {
      TargetGroups: a.targetGroups.map((g) => ({ TargetGroupArn: g.arn, Weight: g.weight })),
      ...(TargetGroupStickinessConfig ? { TargetGroupStickinessConfig } : {}),
    },
  };
}

/** A network load balancer takes the group directly: it has no weighted forward here. */
const toActions = (type: string | undefined, a: TActionBody, current?: Action): Action[] =>
  type === "network" ? [{ Type: "forward", TargetGroupArn: a.targetGroups[0]?.arn }] : [toAction(a, current)];

/** AWS refuses a group of another VPC; the emulator doesn't (measured). It checks the protocols itself. */
export async function checkAction({ Type: type, VpcId: vpcId }: LoadBalancer, port: number, action: TActionBody): Promise<void> {
  if (redirectsToItself(action, port)) throw fieldError("action", "This redirects to itself");
  if (type === "network" && !isPlainForward(action)) throw fieldError("action", networkActionMessage);
  if (action.type !== "forward") return;
  const { elb } = await getClients();
  const found = await explained(elb.send(new DescribeTargetGroupsCommand({ TargetGroupArns: action.targetGroups.map((g) => g.arn) })));
  if ((found.TargetGroups ?? []).some((g) => g.VpcId !== vpcId)) throw fieldError("action", "The target group is in another VPC");
}

async function checkPort(loadBalancerArn: string, port: number, except?: string): Promise<void> {
  const { elb } = await getClients();
  const all = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: loadBalancerArn }), (p) => p.Listeners);
  if (all.some((l) => l.Port === port && l.ListenerArn !== except)) throw conflict("LISTENER_ALREADY_EXISTS", "The load balancer already has a listener on this port");
}

/** An identical listener would be returned as if it were new, so the port is checked first. */
export async function createListener({ loadBalancerArn, port, action }: TCreateListenerBody): Promise<{ arn: string }> {
  const { elb } = await getClients();
  const lb = await findLoadBalancer(loadBalancerArn);
  if (lb.Type !== "application" && lb.Type !== "network") throw fieldError("loadBalancerArn", "Choose an application or network load balancer");
  await checkAction(lb, port, action);
  await checkPort(loadBalancerArn, port);
  const out = await explained(
    elb.send(
      new CreateListenerCommand({
        LoadBalancerArn: loadBalancerArn,
        Protocol: lb.Type === "network" ? "TCP" : "HTTP",
        Port: port,
        DefaultActions: toActions(lb.Type, action),
      }),
    ),
  );
  return { arn: out.Listeners?.[0]?.ListenerArn ?? "" };
}

export async function findListener(arn: string): Promise<Listener> {
  const { elb } = await getClients();
  const found = (await elb.send(new DescribeListenersCommand({ ListenerArns: [arn] }))).Listeners?.[0];
  if (!found) throw new ApiError(404, "LISTENER_NOT_FOUND", "The listener does not exist");
  return found;
}

/** Editing replaces the default action, so it must be one that the form can show completely. */
function assertEditable(l: Listener): void {
  const actions = l.DefaultActions ?? [];
  const known = ["forward", "redirect", "fixed-response"].includes(actions[0]?.Type ?? "");
  if ((l.Protocol !== "HTTP" && l.Protocol !== "TCP") || actions.length !== 1 || !known) {
    throw conflict("LISTENER_NOT_EDITABLE", "Only HTTP and TCP listeners with one plain action can be edited here");
  }
}

export async function updateListener(arn: string, { port, action }: TUpdateListenerBody): Promise<void> {
  const { elb } = await getClients();
  const listener = await findListener(arn);
  assertEditable(listener);
  const loadBalancerArn = listener.LoadBalancerArn ?? "";
  const lb = await findLoadBalancer(loadBalancerArn);
  await checkAction(lb, port, action);
  await checkPort(loadBalancerArn, port, arn);
  // Stickiness isn't on the form, so an edit keeps it.
  const DefaultActions = toActions(lb.Type, action, listener.DefaultActions?.[0]);
  await explained(elb.send(new ModifyListenerCommand({ ListenerArn: arn, Port: port, DefaultActions })));
}

/** Deleting a missing listener succeeds, so it is looked up first. */
export async function deleteListener(arn: string): Promise<void> {
  const { elb } = await getClients();
  await findListener(arn);
  await elb.send(new DeleteListenerCommand({ ListenerArn: arn }));
}
