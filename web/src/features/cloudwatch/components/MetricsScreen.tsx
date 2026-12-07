"use client";

import { useState } from "react";
import Link from "next/link";

import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useMetrics, useNamespaces } from "../hooks/use-cloudwatch";
import { dimensionsText, metricsHref } from "../lib/cloudwatch";
import type { TMetric, TNamespace } from "../types";
import { MetricGraphPanel } from "./MetricGraphPanel";
import { CloudWatchNotice, linkClass, none, ROOT } from "./parts";

const keyOf = (m: TMetric) => `${m.name}|${dimensionsText(m.dimensions)}`;

function Namespaces() {
  const query = useNamespaces();
  const all = query.data?.namespaces ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Metrics"
      count={query.data ? all.length : undefined}
      description="Services publish their metrics under AWS/…; your code publishes its own with PutMetricData. Pick a namespace."
      notice={<CloudWatchNotice />}
      query={query}
    >
      <SimpleTable<TNamespace>
        rows={all}
        keyOf={(n) => n.name}
        empty="No metrics yet: services publish them as they are used."
        columns={[
          {
            header: "Namespace",
            cell: (n) => (
              <Link href={metricsHref(n.name)} className={linkClass}>
                {n.name}
              </Link>
            ),
          },
          { header: "Published by", cell: (n) => (n.name.startsWith("AWS/") ? "AWS" : "You") },
          { header: "Metrics", numeric: true, cell: (n) => n.metrics.toLocaleString("en-US") },
        ]}
      />
    </ListPage>
  );
}

function Namespace({ namespace }: { namespace: string }) {
  const query = useMetrics(namespace);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const all = query.data?.metrics ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((m) => !needle || keyOf(m).toLowerCase().includes(needle));
  const selected = all.find((m) => keyOf(m) === picked) ?? null;
  return (
    <ListPage
      root={ROOT}
      title={namespace}
      count={query.data ? rows.length : undefined}
      description={query.data?.truncated ? "The first 500 metrics, by name." : "Each metric with its dimensions. Graph one to see its datapoints."}
      notice={<CloudWatchNotice />}
      query={query}
      after={selected ? <MetricGraphPanel key={picked} metric={selected} /> : null}
    >
      <div className="flex flex-col gap-3">
        <Link href={metricsHref()} className={`${linkClass} self-start`}>
          All namespaces
        </Link>
        <TextFilter value={filter} onChange={setFilter} placeholder="Find metrics by name or dimension" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TMetric>
          rows={rows}
          keyOf={keyOf}
          empty={all.length ? "No metric matches." : "No metrics in this namespace."}
          columns={[
            { header: "Metric", cell: (m) => <span className="font-bold">{m.name}</span> },
            { header: "Dimensions", cell: (m) => (m.dimensions.length ? <span className="break-all">{dimensionsText(m.dimensions)}</span> : none) },
            {
              header: "Actions",
              cell: (m) => (
                <RowAction label={`Graph ${m.name}`} disabled={keyOf(m) === picked} onClick={() => setPicked(keyOf(m))}>
                  {keyOf(m) === picked ? "Shown below" : "Graph"}
                </RowAction>
              ),
            },
          ]}
        />
      </div>
    </ListPage>
  );
}

export function MetricsScreen({ namespace }: { namespace: string }) {
  return namespace ? <Namespace key={namespace} namespace={namespace} /> : <Namespaces />;
}
