import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { CacheLink, CacheStatus } from "@/features/elasticache/components/parts";
import { KIND_NAME } from "@/features/elasticache/lib/status";

import type { TTopology } from "../types";

export function CachesTab({ topology }: { topology: TTopology }) {
  const subnetName = (id: string) => topology.subnets.find((s) => s.id === id)?.name ?? id;
  return (
    <ConsoleContainer title="Caches" counter={`(${topology.caches.length})`} description="Those with subnets in this VPC.">
      <SimpleTable
        rows={topology.caches}
        keyOf={(c) => `${c.kind} ${c.id}`}
        empty="No caches."
        columns={[
          { header: "Identifier", cell: (c) => <CacheLink kind={c.kind} id={c.id} /> },
          { header: "Status", cell: (c) => <CacheStatus status={c.status} /> },
          { header: "Kind", cell: (c) => KIND_NAME[c.kind] },
          { header: "Engine", cell: (c) => c.engine },
          { header: "Subnets it may live in", cell: (c) => c.subnetIds.map(subnetName).join(", ") },
        ]}
      />
    </ConsoleContainer>
  );
}
