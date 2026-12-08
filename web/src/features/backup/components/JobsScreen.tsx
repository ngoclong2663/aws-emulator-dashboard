"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";

import { useJobs } from "../hooks/use-backup";
import { jobHref } from "../lib/backup";
import type { TJobKind, TJobSummary } from "../types";
import { BackupNotice, JobState, none, ResourceName, ROOT, stamp, VaultLink } from "./parts";
import { BackupDialog } from "./dialogs";

const KINDS: { value: TJobKind; label: string }[] = [
  { value: "backup", label: "Backup jobs" },
  { value: "restore", label: "Restore jobs" },
  { value: "copy", label: "Copy jobs" },
];

export function JobsScreen({ kind: firstKind }: { kind: TJobKind }) {
  const router = useRouter();
  const [kind, setKind] = useState<TJobKind>(firstKind);
  const query = useJobs(kind);
  const [starting, setStarting] = useState(false);
  const rows = query.data?.jobs ?? [];
  const title = KINDS.find((k) => k.value === kind)?.label ?? "Jobs";
  return (
    <ListPage
      root={ROOT}
      title={title}
      count={query.data ? rows.length : undefined}
      description="Every backup, restore and copy, with its state. Open a job to see why it failed and how to fix it."
      notice={<BackupNotice />}
      query={query}
      actions={
        <>
          <ConsoleSelect label="Job type" className="w-40" value={kind} onChange={setKind} options={KINDS} />
          <ConsoleButton variant="primary" onClick={() => setStarting(true)}>
            Back up now
          </ConsoleButton>
        </>
      }
    >
      <SimpleTable<TJobSummary>
        rows={rows}
        keyOf={(j) => j.id}
        empty={kind === "backup" ? "No backup jobs. Choose Back up now." : kind === "restore" ? "No restore jobs. Restore a recovery point from its vault." : "No copy jobs. Copy a recovery point from its vault."}
        columns={[
          {
            header: "Job ID",
            cell: (j) => (
              <Link href={jobHref(j.kind, j.id)} className="font-mono text-[13px] font-bold break-all text-link hover:text-link-hover hover:underline">
                {j.id.slice(0, 13)}
              </Link>
            ),
          },
          { header: "Status", cell: (j) => <JobState state={j.state} /> },
          { header: "Resource", cell: (j) => <ResourceName arn={j.resourceArn} name={j.resourceName} /> },
          { header: "Type", cell: (j) => j.resourceType ?? none },
          { header: kind === "copy" ? "From" : "Vault", cell: (j) => <VaultLink name={j.vault} /> },
          ...(kind === "copy" ? [{ header: "To", cell: (j: TJobSummary) => <VaultLink name={j.targetVault} /> }] : []),
          ...(kind === "restore" ? [{ header: "New resource", cell: (j: TJobSummary) => <ResourceName arn={j.createdResourceArn} /> }] : []),
          { header: "Message", cell: (j) => (j.message ? <span className="line-clamp-2 max-w-96 text-sm">{j.message}</span> : none) },
          { header: "Created", cell: (j) => stamp(j.created) },
        ]}
      />
      {starting ? <BackupDialog resource={null} onClose={() => setStarting(false)} onStarted={(r) => router.push(jobHref(r.kind, r.id))} /> : null}
    </ListPage>
  );
}
