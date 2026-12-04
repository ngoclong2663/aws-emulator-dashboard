import type { Metadata } from "next";

import { CourseScreen } from "@/features/course/components/CourseScreen";
import { answerKey, COURSE, labSummaries, questionSetTitles, unitSummaries } from "@/features/course/content";

export const metadata: Metadata = { title: "Architecture course" };

export default function Page() {
  return (
    <CourseScreen
      title={COURSE.title}
      examName={COURSE.exam.name}
      examFormat={`${COURSE.exam.questions} questions, ${COURSE.exam.minutes} minutes`}
      units={unitSummaries()}
      domains={COURSE.domains.map(({ number, name, weight }) => ({ number, name, weight }))}
      answerKey={answerKey()}
      setTitles={questionSetTitles()}
      labs={labSummaries()}
    />
  );
}
