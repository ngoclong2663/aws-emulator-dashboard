import type { Metadata } from "next";

import { PlansScreen } from "@/features/apigateway/components/KeysScreens";

export const metadata: Metadata = { title: "Usage plans" };

export default function UsagePlansPage() {
  return <PlansScreen />;
}
