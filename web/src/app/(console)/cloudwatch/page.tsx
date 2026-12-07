import type { Metadata } from "next";

import { AlarmsScreen } from "@/features/cloudwatch/components/AlarmsScreen";

export const metadata: Metadata = { title: "Alarms" };

export default function Page() {
  return <AlarmsScreen />;
}
