import { Suspense } from "react";
import type { Metadata } from "next";

import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { ParameterScreen } from "@/features/ssm/components/ParameterScreen";

type ParameterPageProps = { searchParams: Promise<{ name?: string | string[] }> };

export const metadata: Metadata = { title: "Parameter" };

/** Parameter names contain slashes, so the page takes them as ?name=. Revealed values don't survive leaving the page. */
async function ParameterFromSearch({ searchParams }: ParameterPageProps) {
  const { name } = await searchParams;
  const value = typeof name === "string" ? name : "";
  return (
    <ResetOnLeave key={value}>
      <ParameterScreen name={value} />
    </ResetOnLeave>
  );
}

export default function ParameterPage({ searchParams }: ParameterPageProps) {
  return (
    <Suspense>
      <ParameterFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
