import type { Metadata } from "next";

import { ParameterGroupsScreen } from "@/features/elasticache/components/OtherScreens";

export const metadata: Metadata = { title: "Cache parameter groups" };

export default function ParameterGroupsPage() {
  return <ParameterGroupsScreen />;
}
