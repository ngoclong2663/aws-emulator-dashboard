import { Suspense } from "react";
import type { Metadata } from "next";

import { TopicScreen } from "@/features/sns/components/TopicScreen";

type PageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "Topic" };

/** A topic is named by its ARN, which holds colons: a query parameter. */
async function FromSearch({ searchParams }: PageProps) {
  const { arn } = await searchParams;
  return <TopicScreen arn={arn ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
