"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useVaults } from "../hooks/use-backup";
import { vaultHref } from "../lib/backup";
import type { TVault } from "../types";
import { VaultDialog } from "./dialogs";
import { BackupNotice, ROOT, stamp, VaultLink } from "./parts";

export const LockState = ({ vault }: { vault: TVault }) =>
  vault.locked ? (
    <StatusIndicator type="success">{vault.lock?.lockDate ? "Locked (compliance)" : "Locked (governance)"}</StatusIndicator>
  ) : (
    <StatusIndicator type="stopped">Not locked</StatusIndicator>
  );

export function VaultsScreen() {
  const router = useRouter();
  const query = useVaults();
  const [creating, setCreating] = useState(false);
  const rows = query.data?.vaults ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Backup vaults"
      count={query.data ? rows.length : undefined}
      description="Vaults hold recovery points. Vault Lock keeps them from being deleted early, even by an administrator."
      notice={<BackupNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create vault
        </ConsoleButton>
      }
    >
      <SimpleTable<TVault>
        rows={rows}
        keyOf={(v) => v.name}
        empty="No vaults. Create one to keep backups in."
        columns={[
          { header: "Name", cell: (v) => <VaultLink name={v.name} /> },
          { header: "Recovery points", numeric: true, cell: (v) => <span className="num">{v.recoveryPoints}</span> },
          { header: "Vault Lock", cell: (v) => <LockState vault={v} /> },
          { header: "Created", cell: (v) => stamp(v.created) },
        ]}
      />
      {creating ? <VaultDialog onClose={() => setCreating(false)} onSaved={(name) => router.push(vaultHref(name))} /> : null}
    </ListPage>
  );
}
