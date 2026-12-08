"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { usePools } from "../hooks/use-cognito";
import { poolHref } from "../lib/cognito";
import type { TUserPoolSummary } from "../types";
import { CognitoNotice, mono, PoolLink, ROOT, stamp } from "./parts";
import { PoolDialog } from "./PoolDialogs";

export function PoolsScreen() {
  const router = useRouter();
  const query = usePools();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.pools ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((p) => !needle || [p.name, p.id].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="User pools"
      count={query.data ? rows.length : undefined}
      description="A user pool is a directory of users who sign up and sign in, and get tokens for your API. Open one to sign a user in, read their tokens, and see why a sign-in is refused."
      notice={<CognitoNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create user pool
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find user pools by name or ID" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TUserPoolSummary>
          rows={rows}
          keyOf={(p) => p.id}
          empty={all.length ? "No user pool matches." : "No user pools. Create one here, or with Terraform or the CLI."}
          columns={[
            { header: "Name", cell: (p) => <PoolLink id={p.id} name={p.name} /> },
            { header: "ID", cell: (p) => mono(p.id) },
            { header: "Created", cell: (p) => stamp(p.created) },
            { header: "Last changed", cell: (p) => stamp(p.modified) },
          ]}
        />
      </div>
      {creating ? <PoolDialog pool={null} onClose={() => setCreating(false)} onSaved={(id) => router.push(poolHref(id))} /> : null}
    </ListPage>
  );
}
