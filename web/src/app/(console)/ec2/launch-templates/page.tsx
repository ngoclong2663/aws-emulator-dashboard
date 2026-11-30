import type { Metadata } from "next";

import { TemplatesScreen } from "@/features/ec2/components/TemplatesScreens";

export const metadata: Metadata = { title: "Launch templates" };

export default function TemplatesPage() {
  return <TemplatesScreen />;
}
