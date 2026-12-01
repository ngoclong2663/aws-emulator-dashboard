import type { Metadata } from "next";

import { SubnetGroupsScreen } from "@/features/rds/components/OtherScreens";

export const metadata: Metadata = { title: "RDS subnet groups" };

export default function SubnetGroupsPage() {
  return <SubnetGroupsScreen />;
}
