import type { Metadata } from "next";

import { LogGroupsScreen } from "@/features/cloudwatch/components/LogGroupsScreen";

export const metadata: Metadata = { title: "Log groups" };

export default function Page() {
  return <LogGroupsScreen />;
}
