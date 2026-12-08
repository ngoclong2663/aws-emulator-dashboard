"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useIdentityPools } from "../hooks/use-cognito";
import { identityPoolHref } from "../lib/cognito";
import type { TIdentityPoolSummary } from "../types";
import { IdentityPoolDialog } from "./IdentityDialogs";
import { CognitoNotice, IdentityPoolLink, mono, ROOT } from "./parts";

export function IdentityPoolsScreen() {
  const router = useRouter();
  const query = useIdentityPools();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.pools ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((p) => !needle || [p.name, p.id].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Identity pools"
      count={query.data ? rows.length : undefined}
      description="An identity pool trades a sign-in for temporary AWS credentials for an IAM role. Open one to get credentials as a user, and see why they're refused."
      notice={<CognitoNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create identity pool
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find identity pools by name or ID" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TIdentityPoolSummary>
          rows={rows}
          keyOf={(p) => p.id}
          empty={all.length ? "No identity pool matches." : "No identity pools. Create one here, or with Terraform or the CLI."}
          columns={[
            { header: "Name", cell: (p) => <IdentityPoolLink id={p.id} name={p.name} /> },
            { header: "ID", cell: (p) => mono(p.id) },
          ]}
        />
      </div>
      {creating ? <IdentityPoolDialog pool={null} onClose={() => setCreating(false)} onSaved={(id) => router.push(identityPoolHref(id))} /> : null}
    </ListPage>
  );
}
