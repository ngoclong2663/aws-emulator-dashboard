import { Suspense } from "react";
import type { Metadata } from "next";

import { HealthCheckScreen } from "@/features/route53/components/HealthCheckScreen";

type PageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Health check" };

async function FromSearch({ searchParams }: PageProps) {
  const { id } = await searchParams;
  return <HealthCheckScreen id={id ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
