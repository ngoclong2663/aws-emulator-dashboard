import type { Metadata } from "next";

import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { CreateLoadBalancerScreen } from "@/features/elb/components/CreateLoadBalancerScreen";

export const metadata: Metadata = { title: "Create load balancer" };

export default function CreateLoadBalancerPage() {
  // A second visit starts from an empty form.
  return (
    <ResetOnLeave>
      <CreateLoadBalancerScreen />
    </ResetOnLeave>
  );
}
