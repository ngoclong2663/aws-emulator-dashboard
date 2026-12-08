import type { Metadata } from "next";

import { ApisScreen } from "@/features/apigateway/components/ApisScreen";

export const metadata: Metadata = { title: "APIs" };

export default function ApisPage() {
  return <ApisScreen />;
}
