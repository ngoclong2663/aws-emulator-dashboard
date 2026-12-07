import { Suspense } from "react";
import type { Metadata } from "next";

import { LogGroupScreen } from "@/features/cloudwatch/components/LogGroupScreen";

type PageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Log group" };

async function FromSearch({ searchParams }: PageProps) {
  const { name } = await searchParams;
  return <LogGroupScreen name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
