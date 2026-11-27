import { Suspense } from "react";
import type { Metadata } from "next";

import { TableScreen } from "@/features/dynamodb/components/TableScreen";

type TablePageProps = { params: Promise<{ table: string }> };

export async function generateMetadata({ params }: TablePageProps): Promise<Metadata> {
  const { table } = await params;
  return { title: decodeURIComponent(table) };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function TableFromParams({ params }: TablePageProps) {
  const { table } = await params;
  return <TableScreen table={decodeURIComponent(table)} />;
}

export default function TablePage({ params }: TablePageProps) {
  return (
    <Suspense>
      <TableFromParams params={params} />
    </Suspense>
  );
}
