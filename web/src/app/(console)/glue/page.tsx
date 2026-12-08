import type { Metadata } from "next";

import { CatalogScreen } from "@/features/glue/components/CatalogScreen";

export const metadata: Metadata = { title: "Data Catalog" };

export default function CatalogPage() {
  return <CatalogScreen />;
}
