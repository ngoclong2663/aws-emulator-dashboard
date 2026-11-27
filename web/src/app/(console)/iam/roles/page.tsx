import type { Metadata } from "next";

import { RolesScreen } from "@/features/iam/components/IamListScreens";

export const metadata: Metadata = { title: "IAM roles" };

export default function RolesPage() {
  return <RolesScreen />;
}
