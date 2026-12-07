import type { Metadata } from "next";

import { InsightsScreen } from "@/features/cloudwatch/components/InsightsScreen";

export const metadata: Metadata = { title: "Logs Insights" };

export default function Page() {
  return <InsightsScreen />;
}
