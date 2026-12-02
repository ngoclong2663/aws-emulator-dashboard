import type { Metadata } from "next";

import { FunctionsScreen } from "@/features/lambda/components/FunctionsScreen";

export const metadata: Metadata = { title: "Functions" };

export default function Page() {
  return <FunctionsScreen />;
}
