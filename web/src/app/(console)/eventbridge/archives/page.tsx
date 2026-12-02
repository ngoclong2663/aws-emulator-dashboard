import type { Metadata } from "next";

import { ArchivesScreen } from "@/features/events/components/ArchivesScreen";

export const metadata: Metadata = { title: "Event archives" };

export default function Page() {
  return <ArchivesScreen />;
}
