import type { Metadata } from "next";

import { ServicesScreen } from "@/features/home/components/ServicesScreen";

export const metadata: Metadata = { title: "All services" };

export default function ServicesPage() {
  return <ServicesScreen />;
}
