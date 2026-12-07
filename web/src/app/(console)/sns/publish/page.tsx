import { Suspense } from "react";
import type { Metadata } from "next";

import { PublishScreen } from "@/features/sns/components/PublishScreen";

type PageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "Publish message" };

async function FromSearch({ searchParams }: PageProps) {
  const { arn } = await searchParams;
  return <PublishScreen arn={arn ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
