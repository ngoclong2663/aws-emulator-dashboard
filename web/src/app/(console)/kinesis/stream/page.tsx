import { Suspense } from "react";
import type { Metadata } from "next";

import { StreamScreen } from "@/features/kinesis/components/StreamScreen";

type PageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Data stream" };

async function FromSearch({ searchParams }: PageProps) {
  const { name } = await searchParams;
  return <StreamScreen name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
