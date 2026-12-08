"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { CopyText } from "@/components/console/CopyText";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useApis } from "../hooks/use-apigateway";
import { apiHref, KIND_LABELS } from "../lib/apigateway";
import type { TApiSummary } from "../types";
import { HttpApiDialog } from "./HttpDialogs";
import { ApiLink, GatewayNotice, none, ROOT, stamp } from "./parts";

export function ApisScreen() {
  const router = useRouter();
  const query = useApis();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.apis ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((a) => !needle || [a.name, a.id, KIND_LABELS[a.kind]].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="APIs"
      count={query.data ? rows.length : undefined}
      description="HTTP and REST APIs put an HTTPS endpoint in front of your functions. Open one to see its routes, send it a request, and find out what decided the answer."
      notice={<GatewayNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create HTTP API
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find APIs by name, ID or type" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TApiSummary>
          rows={rows}
          keyOf={(a) => `${a.kind}-${a.id}`}
          empty={all.length ? "No API matches." : "No APIs. Create an HTTP API here, or a REST API with Terraform or the CLI."}
          columns={[
            { header: "Name", cell: (a) => <ApiLink kind={a.kind} id={a.id} name={a.name || a.id} /> },
            { header: "Type", cell: (a) => KIND_LABELS[a.kind] },
            { header: "ID", cell: (a) => <span className="font-mono text-[13px]">{a.id}</span> },
            { header: "URL on the emulator", cell: (a) => (a.url ? <CopyText value={a.url} label={`URL of ${a.name}`} /> : <span className="text-counter">WebSocket APIs aren&apos;t shown</span>) },
            { header: "Description", cell: (a) => a.description || none },
            { header: "Created", cell: (a) => stamp(a.created) },
          ]}
        />
      </div>
      {creating ? <HttpApiDialog api={null} onClose={() => setCreating(false)} onSaved={(id) => router.push(apiHref("http", id))} /> : null}
    </ListPage>
  );
}
