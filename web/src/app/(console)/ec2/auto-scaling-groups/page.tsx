import type { Metadata } from "next";

import { GroupsScreen } from "@/features/autoscaling/components/GroupsScreen";

export const metadata: Metadata = { title: "Auto Scaling groups" };

export default function AutoScalingGroupsPage() {
  return <GroupsScreen />;
}
