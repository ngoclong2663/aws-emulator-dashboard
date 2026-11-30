import type { Metadata } from "next";

import { VpcsScreen } from "@/features/vpc/components/VpcsScreen";

export const metadata: Metadata = { title: "Your VPCs" };

export default function VpcsPage() {
  return <VpcsScreen />;
}
