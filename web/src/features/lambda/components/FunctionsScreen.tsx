"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { formatBytesText, formatDateTime, pluralize } from "@/lib/format";

import { useFunctions } from "../hooks/use-lambda";
import type { TFunctionSummary } from "../types";
import { FunctionLink, LambdaNotice, ROOT, RuntimeText } from "./parts";

/** "2026-12-02T02:05:00.311+0000", as Lambda writes it, in the console's format. */
export const modifiedText = (value: string | null) => formatDateTime(value ? value.replace(/\+0000$/, "Z") : null) ?? "-";

export function FunctionsScreen() {
  const router = useRouter();
  const query = useFunctions();
  const [filter, setFilter] = useState("");
  const all = query.data?.functions ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((f) => !needle || [f.name, f.runtime ?? "", f.description ?? "", f.handler ?? ""].some((t) => t.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Functions"
      count={query.data ? rows.length : undefined}
      description="Created by your infrastructure code, the AWS CLI or here."
      notice={<LambdaNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => router.push("/lambda/functions/create")}>
          Create function
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find functions by name, runtime or description" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TFunctionSummary>
          rows={rows}
          keyOf={(f) => f.arn}
          empty={all.length ? "No function matches." : "No functions. Create one here, or with Terraform or the AWS CLI."}
          columns={[
            { header: "Name", cell: (f) => <FunctionLink name={f.name} /> },
            { header: "Runtime", cell: (f) => <RuntimeText runtime={f.runtime} runnable={f.runnable} /> },
            { header: "Handler", cell: (f) => <span className="font-mono text-[13px] break-all">{f.handler ?? "-"}</span> },
            { header: "Memory", cell: (f) => <span className="num">{f.memoryMb} MB</span> },
            { header: "Timeout", cell: (f) => <span className="num">{f.timeoutSeconds} s</span> },
            { header: "Code size", cell: (f) => <span className="num">{formatBytesText(f.codeSize)}</span> },
            { header: "Last modified", cell: (f) => <span className="num">{modifiedText(f.lastModified)}</span> },
          ]}
        />
      </div>
    </ListPage>
  );
}
