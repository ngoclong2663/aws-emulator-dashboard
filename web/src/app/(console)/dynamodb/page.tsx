import type { Metadata } from "next";

import { TablesScreen } from "@/features/dynamodb/components/TablesScreen";

export const metadata: Metadata = { title: "DynamoDB tables" };

export default function DynamoDbPage() {
  return <TablesScreen />;
}
