import { Suspense } from "react";
import type { Metadata } from "next";

import { DesignFromTagScreen } from "@/features/designer/components/DesignFromTagScreen";

type PageProps = { searchParams: Promise<{ key?: string; value?: string }> };

export const metadata: Metadata = { title: "Open as a design" };

/** ?key=Project&value=tf-demo reads the resources with that tag back as a design. */
async function FromSearch({ searchParams }: PageProps) {
  const { key, value } = await searchParams;
  return <DesignFromTagScreen tagKey={key ?? ""} tagValue={value ?? null} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
