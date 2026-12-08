import { Suspense } from "react";
import type { Metadata } from "next";

import { JobScreen } from "@/features/backup/components/JobScreen";
import type { TJobKind } from "@/features/backup/types";

type JobPageProps = { searchParams: Promise<{ kind?: string; id?: string }> };

export const metadata: Metadata = { title: "Job" };

async function JobFromSearch({ searchParams }: JobPageProps) {
  const q = await searchParams;
  const kind: TJobKind = q.kind === "restore" || q.kind === "copy" ? q.kind : "backup";
  return <JobScreen key={`${kind}-${q.id}`} kind={kind} id={q.id ?? ""} />;
}

export default function JobPage({ searchParams }: JobPageProps) {
  return (
    <Suspense>
      <JobFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
