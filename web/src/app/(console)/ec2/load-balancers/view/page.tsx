import { Suspense } from "react";
import type { Metadata } from "next";

import { LoadBalancerScreen } from "@/features/elb/components/LoadBalancerScreen";

type LoadBalancerPageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "Load balancer" };

/** ARNs contain slashes and colons, so the page takes them as ?arn=. */
async function LoadBalancerFromSearch({ searchParams }: LoadBalancerPageProps) {
  return <LoadBalancerScreen arn={(await searchParams).arn ?? ""} />;
}

export default function LoadBalancerPage({ searchParams }: LoadBalancerPageProps) {
  return (
    <Suspense>
      <LoadBalancerFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
