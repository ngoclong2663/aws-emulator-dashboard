import "server-only";

import {
  type ConfigurationItem,
  DescribeComplianceByResourceCommand,
  DescribeConfigRulesCommand,
  GetComplianceDetailsByResourceCommand,
  GetResourceConfigHistoryCommand,
  ListDiscoveredResourcesCommand,
  type ResourceType,
} from "@aws-sdk/client-config-service";

import { RECORDED_TYPES, typeLabel } from "@/features/config/lib/rules";
import type { TCompliance, TConfigItem, TResource, TResourceSummary } from "@/features/config/types";
import { getClients } from "@/server/emulator/clients";

import { reasonOf } from "./reasons";
import { config, hrefOf, iso, nameOf } from "./shared";
import { countsOf } from "./status";

async function complianceOf(type: string): Promise<Map<string, TCompliance>> {
  const { configservice } = await getClients();
  const map = new Map<string, TCompliance>();
  let token: string | undefined;
  do {
    const page = await config(() => configservice.send(new DescribeComplianceByResourceCommand({ ResourceType: type, NextToken: token })));
    for (const c of page.ComplianceByResources ?? []) if (c.ResourceId && c.Compliance?.ComplianceType) map.set(c.ResourceId, c.Compliance.ComplianceType as TCompliance);
    token = page.NextToken || undefined;
  } while (token);
  return map;
}

/** Recorded resources of one type, or of every type with a count. */
export async function listResources(type: string): Promise<{ resources: TResourceSummary[]; types: { type: string; label: string; count: number }[] }> {
  const { configservice } = await getClients();
  const counts = await countsOf();
  const types = type ? [type] : [...new Set([...counts.map((c) => c.type), ...RECORDED_TYPES])];
  const resources: TResourceSummary[] = [];
  for (const t of types) {
    const [compliance, ids] = await Promise.all([
      complianceOf(t),
      (async () => {
        const out: { id: string; name: string }[] = [];
        let token: string | undefined;
        do {
          const page = await config(() => configservice.send(new ListDiscoveredResourcesCommand({ resourceType: t as ResourceType, nextToken: token })));
          for (const r of page.resourceIdentifiers ?? []) out.push({ id: r.resourceId ?? "", name: r.resourceName || nameOf(t, r.resourceId ?? "") });
          token = page.nextToken || undefined;
        } while (token);
        return out;
      })(),
    ]);
    for (const r of ids) resources.push({ type: t, typeLabel: typeLabel(t), id: r.id, name: r.name, href: hrefOf(t, r.id), compliance: compliance.get(r.id) ?? null });
  }
  resources.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  return { resources, types: counts };
}

const pretty = (v: unknown): string | null => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "string") {
    try {
      return JSON.stringify(JSON.parse(v), null, 2);
    } catch {
      return v;
    }
  }
  return JSON.stringify(v, null, 2);
};

function itemOf(c: ConfigurationItem): TConfigItem {
  return {
    time: iso(c.configurationItemCaptureTime),
    status: c.configurationItemStatus ?? "",
    configuration: pretty(c.configuration),
    supplementary: c.supplementaryConfiguration && Object.keys(c.supplementaryConfiguration).length ? pretty(Object.fromEntries(Object.entries(c.supplementaryConfiguration).map(([k, v]) => [k, safeParse(v)]))) : null,
    tags: Object.entries(c.tags ?? {}).map(([key, value]) => ({ key, value })),
  };
}

function safeParse(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export async function getResource(type: string, id: string): Promise<TResource> {
  const { configservice } = await getClients();
  const items: ConfigurationItem[] = [];
  let token: string | undefined;
  do {
    const page = await config(() => configservice.send(new GetResourceConfigHistoryCommand({ resourceType: type as ResourceType, resourceId: id, nextToken: token, limit: 100 })));
    items.push(...(page.configurationItems ?? []));
    token = page.nextToken || undefined;
  } while (token && items.length < 200);
  items.sort((a, b) => (b.configurationItemCaptureTime?.getTime() ?? 0) - (a.configurationItemCaptureTime?.getTime() ?? 0));
  const details = await config(() => configservice.send(new GetComplianceDetailsByResourceCommand({ ResourceType: type, ResourceId: id })));
  const results = details.EvaluationResults ?? [];
  const ruleNames = [...new Set(results.map((r) => r.EvaluationResultIdentifier?.EvaluationResultQualifier?.ConfigRuleName ?? "").filter(Boolean))];
  const rules = ruleNames.length ? ((await config(() => configservice.send(new DescribeConfigRulesCommand({ ConfigRuleNames: ruleNames })))).ConfigRules ?? []) : [];
  const ruleResults = await Promise.all(
    results.map(async (r) => {
      const name = r.EvaluationResultIdentifier?.EvaluationResultQualifier?.ConfigRuleName ?? "";
      const rule = rules.find((x) => x.ConfigRuleName === name);
      let params: Record<string, string> = {};
      try {
        params = Object.fromEntries(Object.entries(JSON.parse(rule?.InputParameters || "{}") as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
      } catch {
        params = {};
      }
      return {
        rule: name,
        compliance: (r.ComplianceType as TCompliance | undefined) ?? "INSUFFICIENT_DATA",
        time: iso(r.ResultRecordedTime),
        reason: r.Annotation || (rule ? await reasonOf(rule.Source?.SourceIdentifier ?? "", type, id, params) : null),
      };
    }),
  );
  ruleResults.sort((a, b) => a.rule.localeCompare(b.rule));
  const worst = ruleResults.some((r) => r.compliance === "NON_COMPLIANT") ? "NON_COMPLIANT" : ruleResults.some((r) => r.compliance === "COMPLIANT") ? "COMPLIANT" : null;
  const first = items[0];
  return {
    type,
    typeLabel: typeLabel(type),
    id,
    name: first?.resourceName || nameOf(type, id),
    href: hrefOf(type, id),
    compliance: worst,
    arn: first?.arn ?? null,
    history: items.map(itemOf),
    rules: ruleResults,
  };
}
