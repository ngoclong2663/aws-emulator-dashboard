import { Suspense } from "react";
import type { Metadata } from "next";

import { MetricsScreen } from "@/features/cloudwatch/components/MetricsScreen";

type PageProps = { searchParams: Promise<{ namespace?: string }> };

export const metadata: Metadata = { title: "Metrics" };

async function FromSearch({ searchParams }: PageProps) {
  const { namespace } = await searchParams;
  return <MetricsScreen namespace={namespace ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
