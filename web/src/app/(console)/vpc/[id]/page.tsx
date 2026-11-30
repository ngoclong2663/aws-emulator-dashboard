import { Suspense } from "react";
import type { Metadata } from "next";

import { VpcScreen } from "@/features/vpc/components/VpcScreen";

type VpcPageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "VPC" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function VpcFromParams({ params }: VpcPageProps) {
  return <VpcScreen id={decodeURIComponent((await params).id)} />;
}

export default function VpcPage({ params }: VpcPageProps) {
  return (
    <Suspense>
      <VpcFromParams params={params} />
    </Suspense>
  );
}
