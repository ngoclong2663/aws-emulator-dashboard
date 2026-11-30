import type { Metadata } from "next";

import { GroupsScreen } from "@/features/iam/components/GroupScreens";

export const metadata: Metadata = { title: "IAM user groups" };

export default function GroupsPage() {
  return <GroupsScreen />;
}
