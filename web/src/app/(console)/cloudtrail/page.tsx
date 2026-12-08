import type { Metadata } from "next";

import { EventsScreen } from "@/features/cloudtrail/components/EventsScreen";

export const metadata: Metadata = { title: "Event history" };

export default function EventsPage() {
  return <EventsScreen />;
}
