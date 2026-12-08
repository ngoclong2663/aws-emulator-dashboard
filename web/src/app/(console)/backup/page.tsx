import { Suspense } from "react";
import type { Metadata } from "next";

import { JobsScreen } from "@/features/backup/components/JobsScreen";
import type { TJobKind } from "@/features/backup/types";

type JobsPageProps = { searchParams: Promise<{ kind?: string }> };

export const metadata: Metadata = { title: "Jobs" };

async function JobsFromSearch({ searchParams }: JobsPageProps) {
  const kind = (await searchParams).kind;
  const k: TJobKind = kind === "restore" || kind === "copy" ? kind : "backup";
  return <JobsScreen key={k} kind={k} />;
}

export default function JobsPage({ searchParams }: JobsPageProps) {
  return (
    <Suspense>
      <JobsFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
