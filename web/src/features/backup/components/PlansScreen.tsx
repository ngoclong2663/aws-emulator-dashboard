"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";

import { usePlans } from "../hooks/use-backup";
import { planHref } from "../lib/backup";
import type { TPlanSummary } from "../types";
import { PlanDialog } from "./dialogs";
import { BackupNotice, PlanLink, ROOT, stamp } from "./parts";

export function PlansScreen() {
  const router = useRouter();
  const query = usePlans();
  const [creating, setCreating] = useState(false);
  const rows = query.data?.plans ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Backup plans"
      count={query.data ? rows.length : undefined}
      description="A plan's rules say when to back up, which vault to use and how long to keep recovery points; its resource assignments say what to back up. Open a plan to see what it picks now."
      notice={<BackupNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create plan
        </ConsoleButton>
      }
    >
      <SimpleTable<TPlanSummary>
        rows={rows}
        keyOf={(p) => p.id}
        empty="No backup plans."
        columns={[
          { header: "Name", cell: (p) => <PlanLink id={p.id} name={p.name} /> },
          { header: "Rules", numeric: true, cell: (p) => <span className="num">{p.ruleCount}</span> },
          { header: "Last run", cell: (p) => stamp(p.lastRun) },
          { header: "Created", cell: (p) => stamp(p.created) },
        ]}
      />
      {creating ? <PlanDialog plan={null} onClose={() => setCreating(false)} onSaved={(id) => router.push(planHref(id))} /> : null}
    </ListPage>
  );
}
