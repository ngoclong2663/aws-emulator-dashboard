import type { Metadata } from "next";

import { UsersScreen } from "@/features/elasticache/components/OtherScreens";

export const metadata: Metadata = { title: "Cache users" };

export default function UsersPage() {
  return <UsersScreen />;
}
