import type { Metadata } from "next";

import { LoadBalancersScreen } from "@/features/elb/components/ListScreens";

export const metadata: Metadata = { title: "Load balancers" };

export default function LoadBalancersPage() {
  return <LoadBalancersScreen />;
}
