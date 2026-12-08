import { Suspense } from "react";
import type { Metadata } from "next";

import { MachineScreen } from "@/features/stepfunctions/components/MachineScreen";

type MachinePageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "State machine" };

async function MachineFromSearch({ searchParams }: MachinePageProps) {
  return <MachineScreen arn={(await searchParams).arn ?? ""} />;
}

export default function MachinePage({ searchParams }: MachinePageProps) {
  return (
    <Suspense>
      <MachineFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
