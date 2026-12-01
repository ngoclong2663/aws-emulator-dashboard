"use client";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { useVpcs } from "@/features/vpc/hooks/use-vpc";
import { formatDateTime } from "@/lib/format";

import { useCaches } from "../hooks/use-elasticache";
import { KIND_NAME, sizeText } from "../lib/status";
import type { TCache } from "../types";
import { CacheLink, CacheNotice, CacheStatus, ROOT } from "./parts";

export function CachesScreen() {
  const query = useCaches();
  const vpcs = useVpcs();
  const rows = query.data?.caches ?? [];
  const vpcName = (id: string | null) => vpcs.data?.vpcs.find((v) => v.id === id)?.name ?? id ?? "-";
  return (
    <ListPage
      root={ROOT}
      title="Caches"
      count={query.data ? rows.length : undefined}
      description="Replication groups, clusters and serverless caches, created by your infrastructure code or the AWS CLI."
      notice={<CacheNotice />}
      query={query}
    >
      <SimpleTable<TCache>
        rows={rows}
        keyOf={(c) => `${c.kind} ${c.id}`}
        empty="No caches. Create one with Terraform or the AWS CLI."
        columns={[
          { header: "Identifier", cell: (c) => <CacheLink kind={c.kind} id={c.id} /> },
          { header: "Status", cell: (c) => <CacheStatus status={c.status} /> },
          { header: "Kind", cell: (c) => KIND_NAME[c.kind] },
          { header: "Engine", cell: (c) => `${c.engine} ${c.engineVersion}` },
          { header: "Size", cell: (c) => sizeText(c) },
          { header: "Node type", cell: (c) => c.nodeType ?? "-" },
          { header: "VPC", cell: (c) => vpcName(c.vpcId) },
          { header: "Created", cell: (c) => <span className="num">{formatDateTime(c.createdAt) ?? "-"}</span> },
        ]}
      />
    </ListPage>
  );
}
