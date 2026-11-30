import type { Metadata } from "next";

import { SecretsScreen } from "@/features/secrets/components/SecretsScreen";

export const metadata: Metadata = { title: "Secrets Manager" };

export default function SecretsPage() {
  return <SecretsScreen />;
}
