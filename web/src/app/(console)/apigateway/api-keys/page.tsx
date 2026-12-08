import type { Metadata } from "next";

import { KeysScreen } from "@/features/apigateway/components/KeysScreens";

export const metadata: Metadata = { title: "API keys" };

export default function ApiKeysPage() {
  return <KeysScreen />;
}
