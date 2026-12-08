import { Suspense } from "react";
import type { Metadata } from "next";

import { IdentityPoolScreen } from "@/features/cognito/components/IdentityPoolScreen";

type IdentityPoolPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Identity pool" };

async function IdentityPoolFromSearch({ searchParams }: IdentityPoolPageProps) {
  return <IdentityPoolScreen id={(await searchParams).id ?? ""} />;
}

export default function IdentityPoolPage({ searchParams }: IdentityPoolPageProps) {
  return (
    <Suspense>
      <IdentityPoolFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
