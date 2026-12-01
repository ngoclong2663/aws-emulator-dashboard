import type { Metadata } from "next";

import { CachesScreen } from "@/features/elasticache/components/CachesScreen";

export const metadata: Metadata = { title: "Caches" };

export default function CachesPage() {
  return <CachesScreen />;
}
