import { Suspense } from "react";
import type { Metadata } from "next";

import { RuleScreen } from "@/features/config/components/RuleScreen";

type RulePageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Config rule" };

async function RuleFromSearch({ searchParams }: RulePageProps) {
  return <RuleScreen name={(await searchParams).name ?? ""} />;
}

export default function RulePage({ searchParams }: RulePageProps) {
  return (
    <Suspense>
      <RuleFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
