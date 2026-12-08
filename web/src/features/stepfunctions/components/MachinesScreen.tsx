"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useMachines } from "../hooks/use-stepfunctions";
import { machineHref, TYPE_LABELS } from "../lib/stepfunctions";
import type { TMachineSummary } from "../types";
import { MachineDialog } from "./MachineDialog";
import { MachineLink, mono, ROOT, StatesNotice, stamp } from "./parts";

export function MachinesScreen() {
  const router = useRouter();
  const query = useMachines();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.machines ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((m) => !needle || [m.name, m.arn, TYPE_LABELS[m.type]].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="State machines"
      count={query.data ? rows.length : undefined}
      description="A state machine runs a workflow: it calls functions and services in order, retries and catches their errors, and waits for callbacks. Open one to run it and see why each run ended as it did."
      notice={<StatesNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create state machine
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find state machines by name, ARN or type" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TMachineSummary>
          rows={rows}
          keyOf={(m) => m.arn}
          empty={all.length ? "No state machine matches." : "No state machines. Create one here, or with Terraform or the CLI."}
          columns={[
            { header: "Name", cell: (m) => <MachineLink arn={m.arn} name={m.name} /> },
            { header: "Type", cell: (m) => TYPE_LABELS[m.type] },
            { header: "ARN", cell: (m) => mono(m.arn) },
            { header: "Created", cell: (m) => stamp(m.created) },
          ]}
        />
      </div>
      {creating ? <MachineDialog machine={null} onClose={() => setCreating(false)} onSaved={(arn) => router.push(machineHref(arn))} /> : null}
    </ListPage>
  );
}
