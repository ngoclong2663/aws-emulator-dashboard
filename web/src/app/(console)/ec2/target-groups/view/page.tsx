import { Suspense } from "react";
import type { Metadata } from "next";

import { TargetGroupScreen } from "@/features/elb/components/TargetGroupScreen";

type TargetGroupPageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "Target group" };

/** ARNs contain slashes and colons, so the page takes them as ?arn=. */
async function TargetGroupFromSearch({ searchParams }: TargetGroupPageProps) {
  return <TargetGroupScreen arn={(await searchParams).arn ?? ""} />;
}

export default function TargetGroupPage({ searchParams }: TargetGroupPageProps) {
  return (
    <Suspense>
      <TargetGroupFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
