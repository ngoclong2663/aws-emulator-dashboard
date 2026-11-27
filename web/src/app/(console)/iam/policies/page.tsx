import type { Metadata } from "next";

import { PoliciesScreen } from "@/features/iam/components/IamListScreens";

export const metadata: Metadata = { title: "IAM policies" };

export default function PoliciesPage() {
  return <PoliciesScreen />;
}
