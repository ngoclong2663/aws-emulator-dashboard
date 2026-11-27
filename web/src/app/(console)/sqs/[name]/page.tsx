import { Suspense } from "react";
import type { Metadata } from "next";

import { QueueScreen } from "@/features/sqs/components/QueueScreen";

type QueuePageProps = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: QueuePageProps): Promise<Metadata> {
  return { title: decodeURIComponent((await params).name) };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function QueueFromParams({ params }: QueuePageProps) {
  return <QueueScreen name={decodeURIComponent((await params).name)} />;
}

export default function QueuePage({ params }: QueuePageProps) {
  return (
    <Suspense>
      <QueueFromParams params={params} />
    </Suspense>
  );
}
