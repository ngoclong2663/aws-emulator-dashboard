import "server-only";

import {
  CreateRuleCommand,
  DeleteRuleCommand,
  DescribeRulesCommand,
  ModifyRuleCommand,
  paginateDescribeRules,
  SetRulePrioritiesCommand,
  type Rule,
  type RuleCondition,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import { MAX_PRIORITY, splitQuery, type TConditionInput, type TCreateRuleBody, type TUpdateRuleBody } from "@/features/elb/schemas/rule-schemas";
import type { TActionBody } from "@/features/elb/schemas/elb-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { conflict, explained, fieldError } from "./errors";
import { checkAction, findListener, toAction } from "./listener-writes";
import { isEditableRule } from "./listeners";
import { findLoadBalancer } from "./load-balancers";

function toCondition({ field, header, values }: TConditionInput): RuleCondition {
  switch (field) {
    case "path-pattern":
      return { Field: field, PathPatternConfig: { Values: values } };
    case "host-header":
      return { Field: field, HostHeaderConfig: { Values: values } };
    case "http-header":
      return { Field: field, HttpHeaderConfig: { HttpHeaderName: header, Values: values } };
    case "http-request-method":
      return { Field: field, HttpRequestMethodConfig: { Values: values } };
    case "source-ip":
      return { Field: field, SourceIpConfig: { Values: values } };
    default:
      return { Field: field, QueryStringConfig: { Values: values.map(splitQuery).map(({ key, value }) => ({ ...(key === null ? {} : { Key: key }), Value: value })) } };
  }
}

/** ".../listener-rule/app/<name>/<lb>/<listener>/<rule>" → ".../listener/app/<name>/<lb>/<listener>". */
const listenerOf = (ruleArn: string) => ruleArn.replace(":listener-rule/", ":listener/").replace(/\/[0-9a-f]{16}$/, "");

/** The emulator also takes rules on network load balancers (measured), which AWS refuses. */
async function checkRule(listenerArn: string, action: TActionBody): Promise<void> {
  const listener = await findListener(listenerArn);
  const lb = await findLoadBalancer(listener.LoadBalancerArn ?? "");
  if (lb.Type !== "application") throw fieldError("listenerArn", "Only application load balancers have rules");
  await checkAction(lb, listener.Port ?? 0, action);
}

async function rulesOf(listenerArn: string): Promise<Rule[]> {
  const { elb } = await getClients();
  const all = await collect(paginateDescribeRules({ client: elb }, { ListenerArn: listenerArn }), (p) => p.Rules);
  return all.filter((r) => !r.IsDefault);
}

/** After the last one, or in the first gap when the last one has the highest priority there is. */
function nextPriority(used: number[]): number {
  const last = Math.max(0, ...used);
  if (last < MAX_PRIORITY) return last + 1;
  let free = 1;
  while (used.includes(free)) free += 1;
  return free;
}

export async function createRule({ listenerArn, priority, conditions, action }: TCreateRuleBody): Promise<{ arn: string }> {
  const { elb } = await getClients();
  await checkRule(listenerArn, action);
  const Priority = priority ?? nextPriority((await rulesOf(listenerArn)).map((r) => Number(r.Priority)));
  const out = await explained(
    elb.send(new CreateRuleCommand({ ListenerArn: listenerArn, Priority, Conditions: conditions.map(toCondition), Actions: [toAction(action)] })),
  );
  return { arn: out.Rules?.[0]?.RuleArn ?? "" };
}

async function findRule(arn: string): Promise<Rule> {
  const { elb } = await getClients();
  const found = (await elb.send(new DescribeRulesCommand({ RuleArns: [arn] }))).Rules?.[0];
  if (!found) throw new ApiError(404, "RULE_NOT_FOUND", "The rule does not exist");
  if (found.IsDefault) throw conflict("DEFAULT_RULE", "The default rule belongs to its listener: edit the listener instead");
  return found;
}

export async function updateRule(arn: string, { conditions, action }: TUpdateRuleBody): Promise<void> {
  const { elb } = await getClients();
  const rule = await findRule(arn);
  if (!isEditableRule(rule)) throw conflict("RULE_NOT_EDITABLE", "This rule has something the form can't show, so it can't be edited here");
  await checkRule(listenerOf(arn), action);
  // Stickiness isn't on the form, so an edit keeps it.
  const Actions = [toAction(action, rule.Actions?.[0])];
  await explained(elb.send(new ModifyRuleCommand({ RuleArn: arn, Conditions: conditions.map(toCondition), Actions })));
}

export async function deleteRule(arn: string): Promise<void> {
  const { elb } = await getClients();
  await findRule(arn);
  await elb.send(new DeleteRuleCommand({ RuleArn: arn }));
}

/**
 * The whole order at once. The rules share out the priorities they already have, so numbers chosen
 * by infrastructure code stay, and a rule added meanwhile isn't put in a place nobody chose.
 */
export async function setOrder(listenerArn: string, order: string[]): Promise<void> {
  const { elb } = await getClients();
  await findListener(listenerArn);
  const rules = await rulesOf(listenerArn);
  const same = order.length === rules.length && new Set(order).size === order.length && rules.every((r) => order.includes(r.RuleArn ?? ""));
  if (!same) throw conflict("RULES_CHANGED", "The listener's rules have changed meanwhile: check the order again");
  const priorities = rules.map((r) => Number(r.Priority)).sort((a, b) => a - b);
  const moved = order
    .map((RuleArn, i) => ({ RuleArn, Priority: priorities[i] }))
    .filter((p) => rules.find((r) => r.RuleArn === p.RuleArn)?.Priority !== String(p.Priority));
  if (moved.length) await explained(elb.send(new SetRulePrioritiesCommand({ RulePriorities: moved })));
}
