import type { Metadata } from "next";

import { BusesScreen } from "@/features/events/components/BusesScreen";

export const metadata: Metadata = { title: "Event buses" };

export default function Page() {
  return <BusesScreen />;
}
