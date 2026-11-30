import type { Metadata } from "next";

import { LaunchScreen } from "@/features/ec2/components/LaunchScreen";

export const metadata: Metadata = { title: "Launch an instance" };

export default function LaunchPage() {
  return <LaunchScreen />;
}
