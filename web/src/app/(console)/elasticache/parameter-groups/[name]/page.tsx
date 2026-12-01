import { Suspense } from "react";
import type { Metadata } from "next";

import { ParameterGroupScreen } from "@/features/elasticache/components/OtherScreens";

type PageProps = { params: Promise<{ name: string }> };

export const metadata: Metadata = { title: "Cache parameter group" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  return <ParameterGroupScreen name={decodeURIComponent((await params).name)} />;
}

export default function ParameterGroupPage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
