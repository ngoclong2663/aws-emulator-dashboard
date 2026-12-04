import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ResultsScreen } from "@/features/course/components/ResultsScreen";
import { questionSet } from "@/features/course/content";
import { setOfAttempt } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ attempt: string }> };

export const metadata: Metadata = { title: "Results" };

/**
 * The attempt itself is in the browser (the progress store); its ID names its question set, so
 * the server sends only those questions.
 */
async function ResultsFromParams({ params }: PageProps) {
  const attempt = decodeURIComponent((await params).attempt);
  const set = questionSet(setOfAttempt(attempt));
  if (!set) notFound();
  return <ResultsScreen set={set} attemptId={attempt} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <ResultsFromParams params={params} />
    </Suspense>
  );
}
