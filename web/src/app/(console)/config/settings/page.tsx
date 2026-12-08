import type { Metadata } from "next";

import { SettingsScreen } from "@/features/config/components/SettingsScreen";

export const metadata: Metadata = { title: "Config settings" };

export default function SettingsPage() {
  return <SettingsScreen />;
}
