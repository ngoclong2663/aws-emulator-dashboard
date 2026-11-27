import { Suspense } from "react";
import type { Metadata } from "next";

import { BucketScreen } from "@/features/s3/components/BucketScreen";

type BucketPageProps = { params: Promise<{ bucket: string }> };

export async function generateMetadata({ params }: BucketPageProps): Promise<Metadata> {
  const { bucket } = await params;
  return { title: decodeURIComponent(bucket) };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function BucketFromParams({ params }: BucketPageProps) {
  const { bucket } = await params;
  return <BucketScreen bucket={decodeURIComponent(bucket)} />;
}

export default function BucketPage({ params }: BucketPageProps) {
  return (
    <Suspense>
      <BucketFromParams params={params} />
    </Suspense>
  );
}
