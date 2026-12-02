"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useBuses, useRules } from "../hooks/use-events";
import { scheduleText, sendHref, targetInfo } from "../lib/targets";
import type { TRule } from "../types";
import { EventsNotice, ROOT, RuleLink, StateText } from "./parts";

const ANY = "any bus";

const targetsText = (arns: string[]) => {
  if (arns.length === 0) return <span className="text-counter">None</span>;
  const { kind, name } = targetInfo(arns[0]);
  return arns.length === 1 ? `${kind} ${name}` : `${pluralize(arns.length, "target")}`;
};

export function RulesScreen({ bus: initial }: { bus: string | null }) {
  const router = useRouter();
  const query = useRules();
  const buses = useBuses();
  const [bus, setBus] = useState(initial ?? ANY);
  const [filter, setFilter] = useState("");
  const all = query.data?.rules ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((r) => (bus === ANY || r.bus === bus) && (!needle || [r.name, r.pattern ?? "", r.schedule ?? "", ...r.targets].some((t) => t.toLowerCase().includes(needle))));
  // A bus from the link may not be in the list, or not yet.
  const names = [...new Set([...(buses.data?.buses ?? []).map((b) => b.name), ...(bus === ANY ? [] : [bus])])].sort();
  return (
    <ListPage
      root={ROOT}
      title="Rules"
      count={query.data ? rows.length : undefined}
      description="Which events go to which targets. Created by your infrastructure code or the AWS CLI."
      notice={<EventsNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => router.push(sendHref(bus === ANY ? "default" : bus))}>
          Send event
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <TextFilter value={filter} onChange={setFilter} placeholder="Find rules by name, pattern or target" countText={pluralize(rows.length, "match", "matches")} className="min-w-0 flex-1" />
          <ConsoleSelect label="Event bus" value={bus} onChange={setBus} options={[{ value: ANY, label: "Any event bus" }, ...names.map((n) => ({ value: n, label: n }))]} className="w-56" />
        </div>
        <SimpleTable<TRule>
          rows={rows}
          keyOf={(r) => r.arn}
          empty={all.length ? "No rule matches." : "No rules. Create one with Terraform or the AWS CLI."}
          columns={[
            { header: "Name", cell: (r) => <RuleLink bus={r.bus} name={r.name} /> },
            { header: "State", cell: (r) => <StateText state={r.state} /> },
            { header: "Event bus", cell: (r) => r.bus },
            { header: "Runs on", cell: (r) => (r.schedule ? <span className="num">{scheduleText(r.schedule)}</span> : "An event pattern") },
            { header: "Targets", cell: (r) => targetsText(r.targets) },
            { header: "Made by", cell: (r) => (r.managedBy ? <span className="text-counter">{r.managedBy}</span> : "You") },
          ]}
        />
      </div>
    </ListPage>
  );
}
