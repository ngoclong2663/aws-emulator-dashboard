import { Suspense } from "react";
import type { Metadata } from "next";

import { RulesScreen } from "@/features/events/components/RulesScreen";

type PageProps = { searchParams: Promise<{ bus?: string }> };

export const metadata: Metadata = { title: "Event rules" };

/** ?bus= chooses one bus. */
async function FromSearch({ searchParams }: PageProps) {
  const { bus } = await searchParams;
  return <RulesScreen key={bus} bus={bus ?? null} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
