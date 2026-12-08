"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";

import { useConfigResources } from "../hooks/use-config";
import { resourceHref } from "../lib/config";
import type { TResourceSummary } from "../types";
import { Compliance, ConfigNotice, linkClass, mono, none, ROOT } from "./parts";

export function ResourcesScreen() {
  const [type, setType] = useState("");
  const query = useConfigResources(type);
  const rows = query.data?.resources ?? [];
  const types = query.data?.types ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Resources"
      count={query.data ? rows.length : undefined}
      description="The resources Config recorded, with how each fares against your rules. Open one to see its configuration history: every change the recorder saw."
      notice={<ConfigNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <div className="w-full max-w-xs">
          <ConsoleSelect
            label="Resource type"
            value={type || "all"}
            onChange={(v) => setType(v === "all" ? "" : v)}
            options={[{ value: "all", label: "All resource types" }, ...types.map((t) => ({ value: t.type, label: `${t.label} (${t.count})` }))]}
          />
        </div>
        <SimpleTable<TResourceSummary>
          rows={rows}
          keyOf={(r) => `${r.type}|${r.id}`}
          empty="No recorded resources. Start the recorder in Settings, then create a bucket or a queue."
          columns={[
            {
              header: "Resource",
              cell: (r) => (
                <Link href={resourceHref(r.type, r.id)} className={`${linkClass} break-all`}>
                  {r.name}
                </Link>
              ),
            },
            { header: "Type", cell: (r) => r.typeLabel },
            { header: "Compliance", cell: (r) => <Compliance value={r.compliance} /> },
            {
              header: "Service page",
              cell: (r) =>
                r.href ? (
                  <Link href={r.href} className="text-link hover:text-link-hover hover:underline">
                    Open
                  </Link>
                ) : (
                  none
                ),
            },
            { header: "Resource ID", cell: (r) => mono(r.id) },
          ]}
        />
      </div>
    </ListPage>
  );
}
