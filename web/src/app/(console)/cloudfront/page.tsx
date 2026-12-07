import type { Metadata } from "next";

import { DistributionsScreen } from "@/features/cloudfront/components/DistributionsScreen";

export const metadata: Metadata = { title: "Distributions" };

export default function Page() {
  return <DistributionsScreen />;
}
