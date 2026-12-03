import { Suspense } from "react";
import type { Metadata } from "next";

import { ResourcesByTagScreen } from "@/features/tags/components/ResourcesByTagScreen";

type PageProps = { searchParams: Promise<{ key?: string; value?: string }> };

export const metadata: Metadata = { title: "Resources by tag" };

/** ?key=Project&value=tf-demo chooses the tag; without value, any value of the key. */
async function FromSearch({ searchParams }: PageProps) {
  const { key, value } = await searchParams;
  return <ResourcesByTagScreen tagKey={key ?? null} tagValue={key ? (value ?? null) : null} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
