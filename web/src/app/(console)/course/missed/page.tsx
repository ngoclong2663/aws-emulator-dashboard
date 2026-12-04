import type { Metadata } from "next";

import { MissedScreen } from "@/features/course/components/MissedScreen";
import { answerKey, setIndex } from "@/features/course/content";

export const metadata: Metadata = { title: "Missed questions" };

export default function Page() {
  return <MissedScreen sets={setIndex()} answerKey={answerKey()} />;
}
