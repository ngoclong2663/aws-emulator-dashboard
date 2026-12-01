import { Suspense } from "react";
import type { Metadata } from "next";

import { ClusterScreen } from "@/features/rds/components/ClusterScreen";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Database cluster" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  return <ClusterScreen id={decodeURIComponent((await params).id)} />;
}

export default function ClusterPage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
