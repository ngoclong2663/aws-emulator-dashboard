"use client";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";

import { useDashboards } from "../hooks/use-cloudwatch";
import type { TDashboard } from "../types";
import { CloudWatchNotice, ROOT, stamp } from "./parts";

export function DashboardsScreen() {
  const query = useDashboards();
  const all = query.data?.dashboards ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Dashboards"
      count={query.data ? all.length : undefined}
      description="Dashboards made with the CLI or Terraform. The console lists them but doesn't draw them: graph a metric under Metrics."
      notice={<CloudWatchNotice />}
      query={query}
    >
      <SimpleTable<TDashboard>
        rows={all}
        keyOf={(d) => d.name}
        empty="No dashboards."
        columns={[
          { header: "Name", cell: (d) => <span className="font-bold break-all">{d.name}</span> },
          { header: "Size", numeric: true, cell: (d) => `${d.size.toLocaleString("en-US")} bytes` },
          { header: "Last change", cell: (d) => stamp(d.modifiedAt) },
        ]}
      />
    </ListPage>
  );
}
