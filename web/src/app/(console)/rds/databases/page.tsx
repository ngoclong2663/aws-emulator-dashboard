import type { Metadata } from "next";

import { DatabasesScreen } from "@/features/rds/components/DatabasesScreen";

export const metadata: Metadata = { title: "Databases" };

export default function DatabasesPage() {
  return <DatabasesScreen />;
}
