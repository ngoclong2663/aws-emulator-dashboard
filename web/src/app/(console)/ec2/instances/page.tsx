import type { Metadata } from "next";

import { InstancesScreen } from "@/features/ec2/components/InstancesScreen";

export const metadata: Metadata = { title: "EC2 instances" };

export default function InstancesPage() {
  return <InstancesScreen />;
}
