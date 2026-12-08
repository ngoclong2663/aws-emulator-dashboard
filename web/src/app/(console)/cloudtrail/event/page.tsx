import { Suspense } from "react";
import type { Metadata } from "next";

import { EventScreen } from "@/features/cloudtrail/components/EventScreen";

type EventPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Event" };

async function EventFromSearch({ searchParams }: EventPageProps) {
  return <EventScreen id={(await searchParams).id ?? ""} />;
}

export default function EventPage({ searchParams }: EventPageProps) {
  return (
    <Suspense>
      <EventFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
