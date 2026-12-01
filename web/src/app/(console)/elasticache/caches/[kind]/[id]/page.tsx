import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CacheScreen } from "@/features/elasticache/components/CacheScreen";
import { isCacheKind } from "@/features/elasticache/lib/status";

type PageProps = { params: Promise<{ kind: string; id: string }> };

export const metadata: Metadata = { title: "Cache" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  const { kind, id } = await params;
  if (!isCacheKind(kind)) notFound();
  return <CacheScreen kind={kind} id={decodeURIComponent(id)} />;
}

export default function CachePage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
