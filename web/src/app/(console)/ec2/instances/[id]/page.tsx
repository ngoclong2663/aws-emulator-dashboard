import { Suspense } from "react";
import type { Metadata } from "next";

import { InstanceScreen } from "@/features/ec2/components/InstanceScreen";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Instance" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  return <InstanceScreen id={decodeURIComponent((await params).id)} />;
}

export default function InstancePage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
