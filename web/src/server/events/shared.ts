import "server-only";

import { ListEventBusesCommand, ListRulesCommand, ListTargetsByRuleCommand, type EventBus, type Rule, type Target } from "@aws-sdk/client-eventbridge";

import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

export const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** EventBridge calls everything missing ResourceNotFoundException, and other services use that name too. */
export async function events<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const { name, message = "" } = (err ?? {}) as { name?: string; message?: string };
    if (name !== "ResourceNotFoundException") throw err;
    if (message.startsWith("Event bus ")) throw new ApiError(404, "BUS_NOT_FOUND", "The event bus does not exist");
    if (message.startsWith("Schedule")) throw new ApiError(404, "SCHEDULE_NOT_FOUND", "The schedule does not exist");
    throw new ApiError(404, "RULE_NOT_FOUND", "The rule does not exist");
  }
}

/** Every page. */
export async function pages<TItem>(page: (token: string | undefined) => Promise<{ items: TItem[] | undefined; next: string | undefined }>): Promise<TItem[]> {
  const all: TItem[] = [];
  let token: string | undefined;
  do {
    const { items, next } = await page(token);
    all.push(...(items ?? []));
    token = next;
  } while (token);
  return all;
}

export const busesOf = (): Promise<EventBus[]> =>
  pages(async (NextToken) => {
    const { eventbridge } = await getClients();
    const out = await eventbridge.send(new ListEventBusesCommand({ NextToken }));
    return { items: out.EventBuses, next: out.NextToken };
  });

export const rulesOf = (bus: string): Promise<Rule[]> =>
  pages(async (NextToken) => {
    const { eventbridge } = await getClients();
    const out = await eventbridge.send(new ListRulesCommand({ EventBusName: bus, NextToken }));
    return { items: out.Rules, next: out.NextToken };
  });

export const targetsOf = (bus: string, rule: string): Promise<Target[]> =>
  pages(async (NextToken) => {
    const { eventbridge } = await getClients();
    const out = await eventbridge.send(new ListTargetsByRuleCommand({ EventBusName: bus, Rule: rule, NextToken }));
    return { items: out.Targets, next: out.NextToken };
  });
