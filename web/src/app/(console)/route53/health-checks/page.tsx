import type { Metadata } from "next";

import { HealthChecksScreen } from "@/features/route53/components/HealthChecksScreen";

export const metadata: Metadata = { title: "Health checks" };

export default function Page() {
  return <HealthChecksScreen />;
}
