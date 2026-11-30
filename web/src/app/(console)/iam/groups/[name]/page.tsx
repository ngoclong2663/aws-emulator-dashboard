import { Suspense } from "react";
import type { Metadata } from "next";

import { GroupScreen } from "@/features/iam/components/GroupScreens";

type GroupPageProps = { params: Promise<{ name: string }> };

export const metadata: Metadata = { title: "IAM user group" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function GroupFromParams({ params }: GroupPageProps) {
  return <GroupScreen name={decodeURIComponent((await params).name)} />;
}

export default function GroupPage({ params }: GroupPageProps) {
  return (
    <Suspense>
      <GroupFromParams params={params} />
    </Suspense>
  );
}
