import { Suspense } from "react";
import type { Metadata } from "next";

import { SendEventScreen } from "@/features/events/components/SendEventScreen";

type PageProps = { searchParams: Promise<{ bus?: string }> };

export const metadata: Metadata = { title: "Send event" };

/** ?bus= chooses the bus. */
async function FromSearch({ searchParams }: PageProps) {
  const { bus } = await searchParams;
  return <SendEventScreen key={bus} bus={bus || "default"} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
