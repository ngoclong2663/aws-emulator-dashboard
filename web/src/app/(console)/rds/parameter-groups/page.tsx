import type { Metadata } from "next";

import { ParameterGroupsScreen } from "@/features/rds/components/OtherScreens";

export const metadata: Metadata = { title: "RDS parameter groups" };

export default function ParameterGroupsPage() {
  return <ParameterGroupsScreen />;
}
