import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuizScreen } from "@/features/course/components/QuizScreen";
import { baseSetIds, questionSet } from "@/features/course/content";
import { missedSet } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ set: string }> };

export const metadata: Metadata = { title: "Missed questions" };

export function generateStaticParams() {
  return baseSetIds().map((set) => ({ set }));
}

/** The missed questions of one quiz or practice exam; which ones is in the browser (the progress store). */
async function MissedFromParams({ params }: PageProps) {
  const set = questionSet(missedSet((await params).set));
  if (!set) notFound();
  return <QuizScreen set={set} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <MissedFromParams params={params} />
    </Suspense>
  );
}
