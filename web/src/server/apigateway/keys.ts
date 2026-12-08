import "server-only";

import {
  CreateApiKeyCommand,
  CreateUsagePlanCommand,
  CreateUsagePlanKeyCommand,
  DeleteApiKeyCommand,
  DeleteUsagePlanCommand,
  DeleteUsagePlanKeyCommand,
  GetApiKeyCommand,
  GetApiKeysCommand,
  GetRestApisCommand,
  GetUsageCommand,
  GetUsagePlanCommand,
  type PatchOperation,
  UpdateApiKeyCommand,
  UpdateUsagePlanCommand,
} from "@aws-sdk/client-api-gateway";
import type { z } from "zod";

import type { keySchema, usagePlanSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import type { TApiKey, TUsage, TUsagePlan } from "@/features/apigateway/types";
import { getClients } from "@/server/emulator/clients";

import { allPlans } from "./apis";
import { gateway, iso, KEY_MISSING, PLAN_MISSING } from "./shared";

export async function listKeys(): Promise<{ keys: TApiKey[] }> {
  const { restapi } = await getClients();
  const [keys, plans] = await Promise.all([gateway(() => restapi.send(new GetApiKeysCommand({ limit: 500 })).then((o) => o.items ?? [])), allPlans()]);
  return {
    keys: keys
      .map((k) => ({
        id: k.id ?? "",
        name: k.name ?? "",
        enabled: k.enabled ?? false,
        description: k.description ? k.description : null,
        created: iso(k.createdDate),
        plans: plans.filter((p) => p.keys.some((x) => x.id === k.id)).map((p) => ({ id: p.id, name: p.name })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  };
}

export async function keyValue(id: string): Promise<{ id: string; value: string }> {
  const { restapi } = await getClients();
  const k = await gateway(() => restapi.send(new GetApiKeyCommand({ apiKey: id, includeValue: true })), KEY_MISSING);
  return { id, value: k.value ?? "" };
}

export async function putKey(b: z.output<typeof keySchema>): Promise<{ id: string }> {
  const { restapi } = await getClients();
  if (!b.id) {
    const out = await gateway(() => restapi.send(new CreateApiKeyCommand({ name: b.name, description: b.description || undefined, enabled: b.enabled })));
    return { id: out.id ?? "" };
  }
  const id = b.id;
  await gateway(
    () =>
      restapi.send(
        new UpdateApiKeyCommand({
          apiKey: id,
          patchOperations: [
            { op: "replace", path: "/name", value: b.name },
            { op: "replace", path: "/description", value: b.description },
            { op: "replace", path: "/enabled", value: String(b.enabled) },
          ],
        }),
      ),
    KEY_MISSING,
  );
  return { id };
}

export async function deleteKey(id: string): Promise<void> {
  const { restapi } = await getClients();
  await gateway(() => restapi.send(new DeleteApiKeyCommand({ apiKey: id })), KEY_MISSING);
}

export async function listPlans(): Promise<{ plans: TUsagePlan[] }> {
  const { restapi } = await getClients();
  const [plans, apis, keys] = await Promise.all([
    allPlans(),
    gateway(() => restapi.send(new GetRestApisCommand({ limit: 500 })).then((o) => o.items ?? [])),
    gateway(() => restapi.send(new GetApiKeysCommand({ limit: 500 })).then((o) => o.items ?? [])),
  ]);
  const names = new Map(apis.map((a) => [a.id ?? "", a.name ?? ""]));
  const enabled = new Map(keys.map((k) => [k.id ?? "", k.enabled ?? false]));
  return {
    plans: plans
      .map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        throttle: p.throttle,
        quota: p.quota,
        stages: p.apiStages.map((s) => ({ apiId: s.apiId, apiName: names.get(s.apiId) ?? null, stage: s.stage })),
        keys: p.keys.map((k) => ({ ...k, enabled: enabled.get(k.id) ?? false })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  };
}

type TPlanBody = z.output<typeof usagePlanSchema>;

export async function putPlan(b: TPlanBody): Promise<{ id: string }> {
  const { restapi } = await getClients();
  let id = b.id;
  let currentStages: string[] = [];
  let currentKeys: string[] = [];
  if (!id) {
    const out = await gateway(() =>
      restapi.send(
        new CreateUsagePlanCommand({
          name: b.name,
          description: b.description || undefined,
          throttle: b.throttle ? { rateLimit: b.throttle.rate, burstLimit: b.throttle.burst } : undefined,
          quota: b.quota ? { limit: b.quota.limit, period: b.quota.period } : undefined,
          apiStages: b.stages.map((s) => ({ apiId: s.apiId, stage: s.stage })),
        }),
      ),
    );
    id = out.id ?? "";
    currentStages = b.stages.map((s) => `${s.apiId}:${s.stage}`);
  } else {
    const planId = id;
    const current = await gateway(() => restapi.send(new GetUsagePlanCommand({ usagePlanId: planId })), PLAN_MISSING);
    currentStages = (current.apiStages ?? []).map((s) => `${s.apiId}:${s.stage}`);
    currentKeys = (await allPlans()).find((p) => p.id === planId)?.keys.map((k) => k.id) ?? [];
    const wanted = b.stages.map((s) => `${s.apiId}:${s.stage}`);
    const ops: PatchOperation[] = [
      { op: "replace", path: "/name", value: b.name },
      { op: "replace", path: "/description", value: b.description },
      ...(b.throttle
        ? [
            { op: "replace" as const, path: "/throttle/rateLimit", value: String(b.throttle.rate) },
            { op: "replace" as const, path: "/throttle/burstLimit", value: String(b.throttle.burst) },
          ]
        : current.throttle
          ? [{ op: "remove" as const, path: "/throttle" }]
          : []),
      ...(b.quota
        ? [
            { op: "replace" as const, path: "/quota/limit", value: String(b.quota.limit) },
            { op: "replace" as const, path: "/quota/period", value: b.quota.period },
          ]
        : current.quota
          ? [{ op: "remove" as const, path: "/quota" }]
          : []),
      ...wanted.filter((s) => !currentStages.includes(s)).map((s) => ({ op: "add" as const, path: "/apiStages", value: s })),
      ...currentStages.filter((s) => !wanted.includes(s)).map((s) => ({ op: "remove" as const, path: "/apiStages", value: s })),
    ];
    await gateway(() => restapi.send(new UpdateUsagePlanCommand({ usagePlanId: planId, patchOperations: ops })), PLAN_MISSING);
  }
  const planId = id;
  for (const keyId of b.keyIds.filter((k) => !currentKeys.includes(k))) await gateway(() => restapi.send(new CreateUsagePlanKeyCommand({ usagePlanId: planId, keyId, keyType: "API_KEY" })), KEY_MISSING);
  for (const keyId of currentKeys.filter((k) => !b.keyIds.includes(k))) await gateway(() => restapi.send(new DeleteUsagePlanKeyCommand({ usagePlanId: planId, keyId })), KEY_MISSING);
  return { id: planId };
}

/** API Gateway refuses to delete a plan that still covers stages: take them off first. */
export async function deletePlan(id: string): Promise<void> {
  const { restapi } = await getClients();
  const plan = await gateway(() => restapi.send(new GetUsagePlanCommand({ usagePlanId: id })), PLAN_MISSING);
  const stages = (plan.apiStages ?? []).map((s) => `${s.apiId}:${s.stage}`);
  if (stages.length) await gateway(() => restapi.send(new UpdateUsagePlanCommand({ usagePlanId: id, patchOperations: stages.map((value) => ({ op: "remove" as const, path: "/apiStages", value })) })), PLAN_MISSING);
  await gateway(() => restapi.send(new DeleteUsagePlanCommand({ usagePlanId: id })), PLAN_MISSING);
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The calls of each key of a plan, day by day, over the last seven days. */
export async function planUsage(id: string): Promise<TUsage> {
  const { restapi } = await getClients();
  const plan = (await listPlans()).plans.find((p) => p.id === id);
  if (!plan) await gateway(() => restapi.send(new GetUsagePlanCommand({ usagePlanId: id })), PLAN_MISSING);
  const end = new Date();
  const start = new Date(end.getTime() - 6 * 86_400_000);
  const out = await gateway(() => restapi.send(new GetUsageCommand({ usagePlanId: id, startDate: day(start), endDate: day(end), limit: 500 })), PLAN_MISSING);
  const days = Array.from({ length: 7 }, (_, i) => day(new Date(start.getTime() + i * 86_400_000)));
  return {
    plan: id,
    start: day(start),
    end: day(end),
    keys: (plan?.keys ?? []).map((k) => {
      const rows = out.items?.[k.id] ?? [];
      return { id: k.id, name: k.name, days: days.map((d, i) => ({ day: d, used: rows[i]?.[0] ?? 0, remaining: rows[i]?.[1] ?? 0 })) };
    }),
  };
}
