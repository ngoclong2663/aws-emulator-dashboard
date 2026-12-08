import { Suspense } from "react";
import type { Metadata } from "next";

import { ResourceScreen } from "@/features/config/components/ResourceScreen";

type ResourcePageProps = { searchParams: Promise<{ type?: string; id?: string }> };

export const metadata: Metadata = { title: "Config resource" };

async function ResourceFromSearch({ searchParams }: ResourcePageProps) {
  const q = await searchParams;
  return <ResourceScreen type={q.type ?? ""} id={q.id ?? ""} />;
}

export default function ResourcePage({ searchParams }: ResourcePageProps) {
  return (
    <Suspense>
      <ResourceFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
