import type { Metadata } from "next";

import { ResourcesScreen } from "@/features/backup/components/ResourcesScreen";

export const metadata: Metadata = { title: "Protected resources" };

export default function Page() {
  return <ResourcesScreen />;
}
