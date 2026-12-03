import type { Metadata } from "next";

import { DesignsScreen } from "@/features/designer/components/DesignsScreen";

export const metadata: Metadata = { title: "Designs" };

export default function Page() {
  return <DesignsScreen />;
}
