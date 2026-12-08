import type { Metadata } from "next";

import { PoolsScreen } from "@/features/cognito/components/PoolsScreen";

export const metadata: Metadata = { title: "User pools" };

export default function PoolsPage() {
  return <PoolsScreen />;
}
