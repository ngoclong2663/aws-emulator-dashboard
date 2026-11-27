import type { Metadata } from "next";

import { UsersScreen } from "@/features/iam/components/IamListScreens";

export const metadata: Metadata = { title: "IAM users" };

export default function UsersPage() {
  return <UsersScreen />;
}
