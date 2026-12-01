import type { Metadata } from "next";

import { SnapshotsScreen } from "@/features/rds/components/OtherScreens";

export const metadata: Metadata = { title: "RDS snapshots" };

export default function SnapshotsPage() {
  return <SnapshotsScreen />;
}
