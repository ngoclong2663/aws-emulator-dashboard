import { Suspense } from "react";
import type { Metadata } from "next";

import { TrailScreen } from "@/features/cloudtrail/components/TrailScreen";

type TrailPageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Trail" };

async function TrailFromSearch({ searchParams }: TrailPageProps) {
  return <TrailScreen name={(await searchParams).name ?? ""} />;
}

export default function TrailPage({ searchParams }: TrailPageProps) {
  return (
    <Suspense>
      <TrailFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
