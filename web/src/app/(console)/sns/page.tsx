import type { Metadata } from "next";

import { TopicsScreen } from "@/features/sns/components/TopicsScreen";

export const metadata: Metadata = { title: "Topics" };

export default function Page() {
  return <TopicsScreen />;
}
