import type { Metadata } from "next";

import { DashboardsScreen } from "@/features/cloudwatch/components/DashboardsScreen";

export const metadata: Metadata = { title: "Dashboards" };

export default function Page() {
  return <DashboardsScreen />;
}
