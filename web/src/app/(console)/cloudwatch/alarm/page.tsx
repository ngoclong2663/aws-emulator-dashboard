import { Suspense } from "react";
import type { Metadata } from "next";

import { AlarmScreen } from "@/features/cloudwatch/components/AlarmScreen";

type PageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Alarm" };

async function FromSearch({ searchParams }: PageProps) {
  const { name } = await searchParams;
  return <AlarmScreen name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
