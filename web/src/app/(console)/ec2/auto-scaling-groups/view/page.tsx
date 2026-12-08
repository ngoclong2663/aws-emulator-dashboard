import { Suspense } from "react";
import type { Metadata } from "next";

import { GroupScreen } from "@/features/autoscaling/components/GroupScreen";

type GroupPageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Auto Scaling group" };

/** Group names may hold spaces and slashes, so the page takes them as ?name=. */
async function GroupFromSearch({ searchParams }: GroupPageProps) {
  return <GroupScreen name={(await searchParams).name ?? ""} />;
}

export default function GroupPage({ searchParams }: GroupPageProps) {
  return (
    <Suspense>
      <GroupFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
