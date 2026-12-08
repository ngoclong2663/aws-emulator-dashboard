import type { Metadata } from "next";

import { MachinesScreen } from "@/features/stepfunctions/components/MachinesScreen";

export const metadata: Metadata = { title: "State machines" };

export default function MachinesPage() {
  return <MachinesScreen />;
}
