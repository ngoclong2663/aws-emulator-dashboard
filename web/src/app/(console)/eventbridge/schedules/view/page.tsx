import { Suspense } from "react";
import type { Metadata } from "next";

import { ScheduleScreen } from "@/features/events/components/ScheduleScreens";

type PageProps = { searchParams: Promise<{ group?: string; name?: string }> };

export const metadata: Metadata = { title: "Schedule" };

/** By group and name, as the API takes them. */
async function FromSearch({ searchParams }: PageProps) {
  const { group, name } = await searchParams;
  return <ScheduleScreen group={group ?? ""} name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
