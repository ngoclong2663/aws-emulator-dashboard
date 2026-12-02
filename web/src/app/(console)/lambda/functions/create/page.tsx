import type { Metadata } from "next";

import { CreateFunctionScreen } from "@/features/lambda/components/CreateFunctionScreen";

export const metadata: Metadata = { title: "Create function" };

export default function Page() {
  return <CreateFunctionScreen />;
}
