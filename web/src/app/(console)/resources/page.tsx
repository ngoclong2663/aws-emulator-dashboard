import { Suspense } from "react";
import type { Metadata } from "next";

import { ResourcesByTagScreen } from "@/features/tags/components/ResourcesByTagScreen";

type PageProps = { searchParams: Promise<{ key?: string; value?: string; view?: string }> };

export const metadata: Metadata = { title: "Resources by tag" };

/** ?key=Project&value=tf-demo chooses the tag; without value, any value of the key. &view=diagram shows the diagram, &view=cost the cost. */
async function FromSearch({ searchParams }: PageProps) {
  const { key, value, view } = await searchParams;
  return <ResourcesByTagScreen tagKey={key ?? null} tagValue={key ? (value ?? null) : null} view={view === "diagram" || view === "cost" ? view : "table"} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
