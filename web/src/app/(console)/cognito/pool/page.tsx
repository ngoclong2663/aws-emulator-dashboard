import { Suspense } from "react";
import type { Metadata } from "next";

import { PoolScreen } from "@/features/cognito/components/PoolScreen";

type PoolPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "User pool" };

async function PoolFromSearch({ searchParams }: PoolPageProps) {
  return <PoolScreen id={(await searchParams).id ?? ""} />;
}

export default function PoolPage({ searchParams }: PoolPageProps) {
  return (
    <Suspense>
      <PoolFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
