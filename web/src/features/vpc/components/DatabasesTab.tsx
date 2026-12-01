import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { DatabaseLink, DatabaseStatus } from "@/features/rds/components/parts";

import type { TTopology } from "../types";

export function DatabasesTab({ topology }: { topology: TTopology }) {
  const subnetName = (id: string) => topology.subnets.find((s) => s.id === id)?.name ?? id;
  return (
    <ConsoleContainer title="Databases" counter={`(${topology.databases.length})`} description="Those whose subnet group is in this VPC.">
      <SimpleTable
        rows={topology.databases}
        keyOf={(d) => `${d.cluster} ${d.id}`}
        empty="No databases."
        columns={[
          { header: "Identifier", cell: (d) => <DatabaseLink id={d.id} cluster={d.cluster} /> },
          { header: "Status", cell: (d) => <DatabaseStatus status={d.status} /> },
          { header: "Kind", cell: (d) => (d.cluster ? "Cluster" : "Instance") },
          { header: "Engine", cell: (d) => d.engine },
          { header: "Subnets it may live in", cell: (d) => d.subnetIds.map(subnetName).join(", ") },
        ]}
      />
    </ConsoleContainer>
  );
}
