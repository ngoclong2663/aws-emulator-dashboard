"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { JsonBlock } from "@/features/iam/components/JsonBlock";

import { useConfigResource } from "../hooks/use-config";
import { RESOURCES_HREF } from "../lib/config";
import type { TConfigItem, TResource } from "../types";
import { Compliance, ConfigNotice, linkClass, mono, none, ROOT, RuleLink, stamp } from "./parts";

type TRuleRow = TResource["rules"][number];

const pretty = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

function HistoryPanel({ resource }: { resource: TResource }) {
  const [open, setOpen] = useState(0);
  const shown = resource.history[open] ?? null;
  return (
    <ConsoleContainer title="Configuration history" counter={`(${resource.history.length})`} description="Each configuration item the recorder saved, newest first. The recorder saves one when the resource changes.">
      <div className="flex flex-col gap-3">
        <SimpleTable<TConfigItem & { i: number }>
          rows={resource.history.map((h, i) => ({ ...h, i }))}
          keyOf={(h) => String(h.i)}
          empty="No configuration items."
          columns={[
            { header: "Recorded", cell: (h) => stamp(h.time) },
            { header: "Status", cell: (h) => h.status },
            { header: "Tags", cell: (h) => (h.tags.length ? h.tags.map((t) => `${t.key}=${t.value}`).join(", ") : none) },
            {
              header: "Actions",
              cell: (h) => (
                <RowAction label={`Show the configuration recorded at ${h.time ?? "an unknown time"}`} onClick={() => setOpen(h.i)}>
                  {open === h.i ? "Shown" : "Show"}
                </RowAction>
              ),
            },
          ]}
        />
        {shown ? (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            {shown.configuration ? <JsonBlock text={pretty(shown.configuration)} label="Configuration" /> : <p className="text-sm">No configuration in this item.</p>}
            {shown.supplementary && shown.supplementary !== "{}" ? <JsonBlock text={pretty(shown.supplementary)} label="Supplementary configuration" /> : null}
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

export function ResourceScreen({ type, id }: { type: string; id: string }) {
  const query = useConfigResource(type, id);
  const r = query.data;
  return (
    <DetailPage root={ROOT} section="Resources" sectionHref={RESOURCES_HREF} name={r?.name ?? id} noun="resource" missingCode="RESOURCE_NOT_FOUND" notice={<ConfigNotice />} query={query}>
      {r ? (
        <>
          <ConsoleContainer title="Rules" counter={`(${r.rules.length})`} description="Every rule with a result for this resource.">
            <SimpleTable<TRuleRow>
              rows={r.rules}
              keyOf={(x) => x.rule}
              empty="No rule has evaluated this resource."
              columns={[
                { header: "Rule", cell: (x) => <RuleLink name={x.rule} /> },
                { header: "Compliance", cell: (x) => <Compliance value={x.compliance} /> },
                { header: "Why", cell: (x) => (x.reason ? <span className="block max-w-[50ch]">{x.reason}</span> : none) },
                { header: "Evaluated", cell: (x) => stamp(x.time) },
              ]}
            />
          </ConsoleContainer>
          <HistoryPanel resource={r} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: `${r.typeLabel} (${r.type})` },
                { label: "Resource ID", value: mono(r.id) },
                { label: "ARN", value: r.arn ? mono(r.arn) : none },
                { label: "Compliance", value: <Compliance value={r.compliance} /> },
                {
                  label: "Service page",
                  value: r.href ? (
                    <Link href={r.href} className={linkClass}>
                      {r.name}
                    </Link>
                  ) : (
                    none
                  ),
                },
              ]}
            />
          </ConsoleContainer>
        </>
      ) : null}
    </DetailPage>
  );
}
