import type { Metadata } from "next";

import { WorkgroupsScreen } from "@/features/athena/components/WorkgroupsScreen";

export const metadata: Metadata = { title: "Workgroups" };

export default function Page() {
  return <WorkgroupsScreen />;
}
