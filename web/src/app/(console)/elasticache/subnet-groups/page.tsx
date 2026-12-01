import type { Metadata } from "next";

import { SubnetGroupsScreen } from "@/features/elasticache/components/OtherScreens";

export const metadata: Metadata = { title: "Cache subnet groups" };

export default function SubnetGroupsPage() {
  return <SubnetGroupsScreen />;
}
