import type { Metadata } from "next";

import { PlansScreen } from "@/features/backup/components/PlansScreen";

export const metadata: Metadata = { title: "Backup plans" };

export default function Page() {
  return <PlansScreen />;
}
