import type { Metadata } from "next";

import { ResourcesScreen } from "@/features/config/components/ResourcesScreen";

export const metadata: Metadata = { title: "Config resources" };

export default function ResourcesPage() {
  return <ResourcesScreen />;
}
