import { Suspense } from "react";
import type { Metadata } from "next";

import { TableScreen } from "@/features/glue/components/TableScreen";

type TablePageProps = { searchParams: Promise<{ database?: string; name?: string }> };

export const metadata: Metadata = { title: "Table" };

async function TableFromSearch({ searchParams }: TablePageProps) {
  const q = await searchParams;
  return <TableScreen database={q.database ?? ""} name={q.name ?? ""} />;
}

export default function TablePage({ searchParams }: TablePageProps) {
  return (
    <Suspense>
      <TableFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
