import type { Metadata } from "next";

import { ExamsScreen } from "@/features/course/components/ExamsScreen";
import { answerKey, COURSE, domainQuota, examSummaries } from "@/features/course/content";

export const metadata: Metadata = { title: "Practice exams" };

export default function Page() {
  const quota = domainQuota(COURSE);
  return <ExamsScreen exams={examSummaries()} answerKey={answerKey()} quota={COURSE.domains.map((d) => ({ domain: d.number, name: d.name, questions: quota[d.number] ?? 0 }))} />;
}
