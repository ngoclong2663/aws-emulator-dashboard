import type { Metadata } from "next";

import { SchedulesScreen } from "@/features/events/components/ScheduleScreens";

export const metadata: Metadata = { title: "Schedules" };

export default function Page() {
  return <SchedulesScreen />;
}
