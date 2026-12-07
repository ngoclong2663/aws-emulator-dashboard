import type { Metadata } from "next";

import { StreamsScreen } from "@/features/kinesis/components/StreamsScreen";

export const metadata: Metadata = { title: "Data streams" };

export default function Page() {
  return <StreamsScreen />;
}
