import type { Metadata } from "next";

import { TrailsScreen } from "@/features/cloudtrail/components/TrailsScreen";

export const metadata: Metadata = { title: "Trails" };

export default function TrailsPage() {
  return <TrailsScreen />;
}
