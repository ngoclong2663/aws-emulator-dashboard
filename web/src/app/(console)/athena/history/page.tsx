import type { Metadata } from "next";

import { HistoryScreen } from "@/features/athena/components/HistoryScreen";

export const metadata: Metadata = { title: "Recent queries" };

export default function Page() {
  return <HistoryScreen />;
}
