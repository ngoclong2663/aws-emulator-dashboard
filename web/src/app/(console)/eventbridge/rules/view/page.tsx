import { Suspense } from "react";
import type { Metadata } from "next";

import { RuleScreen } from "@/features/events/components/RuleScreen";

type PageProps = { searchParams: Promise<{ bus?: string; name?: string }> };

export const metadata: Metadata = { title: "Event rule" };

/** A rule is named by its bus and its own name, so both are query parameters. */
async function FromSearch({ searchParams }: PageProps) {
  const { bus, name } = await searchParams;
  return <RuleScreen bus={bus ?? ""} name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
