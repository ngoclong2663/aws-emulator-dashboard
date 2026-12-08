import { Suspense } from "react";
import type { Metadata } from "next";

import { QueryScreen } from "@/features/athena/components/QueryScreen";

type QueryPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Query" };

async function QueryFromSearch({ searchParams }: QueryPageProps) {
  const id = (await searchParams).id ?? "";
  return <QueryScreen key={id} id={id} />;
}

export default function QueryPage({ searchParams }: QueryPageProps) {
  return (
    <Suspense>
      <QueryFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
