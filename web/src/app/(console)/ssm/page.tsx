import type { Metadata } from "next";

import { ParametersScreen } from "@/features/ssm/components/ParametersScreen";

export const metadata: Metadata = { title: "Parameter Store" };

export default function ParametersPage() {
  return <ParametersScreen />;
}
