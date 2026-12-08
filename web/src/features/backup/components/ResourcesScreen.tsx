"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";

import { useResources } from "../hooks/use-backup";
import { jobHref } from "../lib/backup";
import type { TResource } from "../types";
import { BackupDialog } from "./dialogs";
import { BackupNotice, none, ResourceName, ROOT } from "./parts";

export function ResourcesScreen() {
  const router = useRouter();
  const query = useResources();
  const [backingUp, setBackingUp] = useState<TResource | null>(null);
  const rows = query.data?.resources ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Protected resources"
      count={query.data ? rows.length : undefined}
      description="The resources AWS Backup can back up here: DynamoDB tables, S3 buckets, EBS volumes and EFS file systems, with the tags a plan picks them by."
      notice={<BackupNotice />}
      query={query}
    >
      <SimpleTable<TResource>
        rows={rows}
        keyOf={(r) => r.arn}
        empty="No resources: create a DynamoDB table first."
        columns={[
          { header: "Name", cell: (r) => <ResourceName arn={r.arn} name={r.name} /> },
          { header: "Type", cell: (r) => r.type },
          {
            header: "Tags",
            cell: (r) =>
              Object.keys(r.tags).length ? (
                <span className="font-mono text-[13px] break-all">
                  {Object.entries(r.tags)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(", ")}
                </span>
              ) : (
                none
              ),
          },
          { header: "Restore in the emulator", cell: (r) => (r.restorable ? "Yes, to a new table" : "No: it keeps no data") },
          {
            header: "Actions",
            cell: (r) => (
              <RowAction label={`Back up ${r.name} now`} onClick={() => setBackingUp(r)}>
                Back up now
              </RowAction>
            ),
          },
        ]}
      />
      {backingUp ? <BackupDialog resource={backingUp} onClose={() => setBackingUp(null)} onStarted={(r) => router.push(jobHref(r.kind, r.id))} /> : null}
    </ListPage>
  );
}
