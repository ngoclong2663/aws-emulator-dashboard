"use client";

import Link from "next/link";

import { SimpleTable } from "@/components/console/SimpleTable";

import { useVpcs } from "../hooks/use-vpc";

type TSubnetGroup = { name: string; description: string; vpcId: string | null; subnets: { id: string; zone: string }[] };

/** The subnet groups of RDS and ElastiCache. The emulator can name a VPC that doesn't exist, so only a real one is linked. */
export function SubnetGroupsTable({ rows }: { rows: TSubnetGroup[] }) {
  const vpcs = useVpcs();
  const vpc = (id: string | null) => vpcs.data?.vpcs.find((v) => v.id === id);
  return (
    <SimpleTable<TSubnetGroup>
      rows={rows}
      keyOf={(g) => g.name}
      empty="No subnet groups."
      columns={[
        { header: "Name", cell: (g) => <span className="font-bold">{g.name}</span> },
        { header: "Description", cell: (g) => g.description || "-" },
        {
          header: "VPC",
          cell: (g) =>
            vpc(g.vpcId) ? (
              <Link href={`/vpc/${g.vpcId}`} className="font-bold text-link hover:text-link-hover hover:underline">
                {vpc(g.vpcId)?.name ?? g.vpcId}
              </Link>
            ) : (
              "-"
            ),
        },
        {
          header: "Subnets",
          cell: (g) =>
            g.subnets.length ? (
              <ul>
                {g.subnets.map((s) => (
                  <li key={s.id}>
                    <span className="font-mono text-[13px]">{s.id}</span> ({s.zone})
                  </li>
                ))}
              </ul>
            ) : (
              "None"
            ),
        },
      ]}
    />
  );
}
