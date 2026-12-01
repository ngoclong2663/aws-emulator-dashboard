import type { Metadata } from "next";

import { SnapshotsScreen } from "@/features/elasticache/components/OtherScreens";

export const metadata: Metadata = { title: "Cache snapshots" };

export default function SnapshotsPage() {
  return <SnapshotsScreen />;
}
