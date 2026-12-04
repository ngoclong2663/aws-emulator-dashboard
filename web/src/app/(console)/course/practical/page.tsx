import type { Metadata } from "next";

import { LessonMarkdown } from "@/features/course/components/LessonMarkdown";
import { PracticalScreen } from "@/features/course/components/PracticalScreen";
import { allLabs, labUnit } from "@/features/course/content";

export const metadata: Metadata = { title: "Practical exam" };

export default function Page() {
  const labs = allLabs().flatMap((lab) =>
    lab.practical
      ? [
          {
            id: lab.id,
            title: lab.title,
            minutes: lab.practical.minutes,
            region: lab.region,
            unitLabel: labUnit(lab).label,
            requirements: lab.requirements.map((r) => r.text),
            solution: lab.solution.design,
            scenario: <LessonMarkdown source={lab.scenario} />,
            solutionNotes: <LessonMarkdown source={lab.solution.notes} />,
          },
        ]
      : [],
  );
  return <PracticalScreen labs={labs} />;
}
