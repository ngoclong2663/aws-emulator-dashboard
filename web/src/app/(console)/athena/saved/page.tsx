import type { Metadata } from "next";

import { SavedScreen } from "@/features/athena/components/SavedScreen";

export const metadata: Metadata = { title: "Saved queries" };

export default function Page() {
  return <SavedScreen />;
}
