import { Suspense } from "react";
import type { Metadata } from "next";

import { ExecutionScreen } from "@/features/stepfunctions/components/ExecutionScreen";

type ExecutionPageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "Execution" };

async function ExecutionFromSearch({ searchParams }: ExecutionPageProps) {
  return <ExecutionScreen arn={(await searchParams).arn ?? ""} />;
}

export default function ExecutionPage({ searchParams }: ExecutionPageProps) {
  return (
    <Suspense>
      <ExecutionFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
