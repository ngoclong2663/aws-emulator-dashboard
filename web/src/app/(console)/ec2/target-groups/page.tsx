import type { Metadata } from "next";

import { TargetGroupsScreen } from "@/features/elb/components/ListScreens";

export const metadata: Metadata = { title: "Target groups" };

export default function TargetGroupsPage() {
  return <TargetGroupsScreen />;
}
