import type { Metadata } from "next";

import { RulesScreen } from "@/features/config/components/RulesScreen";

export const metadata: Metadata = { title: "Config rules" };

export default function RulesPage() {
  return <RulesScreen />;
}
