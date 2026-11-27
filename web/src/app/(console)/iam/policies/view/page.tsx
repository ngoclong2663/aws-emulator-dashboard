import { Suspense } from "react";
import type { Metadata } from "next";

import { PolicyScreen } from "@/features/iam/components/IamDetailScreens";

type PolicyPageProps = { searchParams: Promise<{ arn?: string }> };

export const metadata: Metadata = { title: "IAM policy" };

/** Policy ARNs contain slashes and colons, so the page takes them as ?arn=. */
async function PolicyFromSearch({ searchParams }: PolicyPageProps) {
  return <PolicyScreen arn={(await searchParams).arn ?? ""} />;
}

export default function PolicyPage({ searchParams }: PolicyPageProps) {
  return (
    <Suspense>
      <PolicyFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
