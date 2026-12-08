import { Suspense } from "react";
import type { Metadata } from "next";

import { PlanScreen } from "@/features/backup/components/PlanScreen";

type PageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Backup plan" };

async function FromSearch({ searchParams }: PageProps) {
  const value = (await searchParams).id ?? "";
  return <PlanScreen key={value} id={value} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
