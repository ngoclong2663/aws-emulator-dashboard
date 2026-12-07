import type { Metadata } from "next";

import { ZonesScreen } from "@/features/route53/components/ZonesScreen";

export const metadata: Metadata = { title: "Hosted zones" };

export default function Page() {
  return <ZonesScreen />;
}
