import type { ReactNode } from "react";

import { ServiceFrame } from "@/components/app-shell/ServiceFrame";

export default function Layout({ children }: { children: ReactNode }) {
  return <ServiceFrame service="stepfunctions">{children}</ServiceFrame>;
}
