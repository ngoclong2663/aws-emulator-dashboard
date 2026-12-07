import { Suspense } from "react";
import type { Metadata } from "next";

import { DistributionScreen } from "@/features/cloudfront/components/DistributionScreen";

type PageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Distribution" };

async function FromSearch({ searchParams }: PageProps) {
  const { id } = await searchParams;
  return <DistributionScreen id={id ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
