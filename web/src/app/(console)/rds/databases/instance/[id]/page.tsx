import { Suspense } from "react";
import type { Metadata } from "next";

import { InstanceScreen } from "@/features/rds/components/InstanceScreen";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Database" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  return <InstanceScreen id={decodeURIComponent((await params).id)} />;
}

export default function DatabasePage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
