import type { Metadata } from "next";

import { KeyPairsScreen } from "@/features/ec2/components/KeyPairsScreen";

export const metadata: Metadata = { title: "Key pairs" };

export default function KeyPairsPage() {
  return <KeyPairsScreen />;
}
