import type { Metadata } from "next";

import { VaultsScreen } from "@/features/backup/components/VaultsScreen";

export const metadata: Metadata = { title: "Backup vaults" };

export default function Page() {
  return <VaultsScreen />;
}
