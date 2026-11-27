import type { Metadata } from "next";

import { QueuesScreen } from "@/features/sqs/components/QueuesScreen";

export const metadata: Metadata = { title: "SQS queues" };

export default function SqsPage() {
  return <QueuesScreen />;
}
