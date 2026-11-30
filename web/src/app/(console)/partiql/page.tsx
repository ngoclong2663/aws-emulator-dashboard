import type { Metadata } from "next";

import { PartiqlScreen } from "@/features/dynamodb/components/PartiqlScreen";

export const metadata: Metadata = { title: "PartiQL editor" };

/** Not under /dynamodb: it would hide a table named "partiql". */
export default function PartiqlPage() {
  return <PartiqlScreen />;
}
