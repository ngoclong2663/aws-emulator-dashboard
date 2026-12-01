import type { Metadata } from "next";

import { HomeScreen } from "@/features/home/components/HomeScreen";

export const metadata: Metadata = { title: "Console Home" };

export default function HomePage() {
  return <HomeScreen />;
}
