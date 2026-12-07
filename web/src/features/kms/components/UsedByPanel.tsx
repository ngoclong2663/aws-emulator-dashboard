"use client";

import Link from "next/link";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useKeyUsers } from "../hooks/use-kms";
import type { TKeyUser } from "../types";
import { linkClass } from "./parts";

/** Disabling or deleting the key makes all of these unreadable: worth knowing first. */
export function UsedByPanel({ id, open, onOpen }: { id: string; open: boolean; onOpen: () => void }) {
  const query = useKeyUsers(id, open);
  return (
    <ConsoleContainer
      title="Used by"
      counter={query.data ? `(${query.data.users.length})` : undefined}
      description="Resources whose service reports this key. Disable or delete it, and their data can't be read."
      actions={open ? <ConsoleButton disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Reading…" : "Look again"}</ConsoleButton> : null}
    >
      {!open ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground">Reads every bucket, queue, table, secret, SecureString parameter, database, file system, stream and topic.</p>
          <ConsoleButton onClick={onOpen}>Find what uses this key</ConsoleButton>
        </div>
      ) : query.isError ? (
        <p className="text-negative">{query.error.message}</p>
      ) : !query.data ? (
        <StatusIndicator type="pending">Reading every service</StatusIndicator>
      ) : (
        <div className="flex flex-col gap-2">
          <SimpleTable<TKeyUser>
            rows={query.data.users}
            keyOf={(u) => `${u.service} ${u.type} ${u.name}`}
            empty="Nothing reports this key."
            columns={[
              { header: "Service", cell: (u) => u.service },
              { header: "Type", cell: (u) => u.type },
              {
                header: "Name",
                cell: (u) =>
                  u.href ? (
                    <Link href={u.href} className={`${linkClass} break-all`}>
                      {u.name}
                    </Link>
                  ) : (
                    <span className="break-all">{u.name}</span>
                  ),
              },
            ]}
          />
          {query.data.unreadable.length ? <StatusIndicator type="warning">{`Couldn't read ${query.data.unreadable.join(", ")}: the list may miss some there.`}</StatusIndicator> : null}
        </div>
      )}
    </ConsoleContainer>
  );
}
