import type { Metadata } from "next";

import { IdentityPoolsScreen } from "@/features/cognito/components/IdentityPoolsScreen";

export const metadata: Metadata = { title: "Identity pools" };

export default function IdentityPoolsPage() {
  return <IdentityPoolsScreen />;
}
