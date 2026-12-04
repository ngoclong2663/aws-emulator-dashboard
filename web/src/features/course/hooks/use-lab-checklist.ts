import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchTagDesign } from "@/features/designer/api/designer-api";
import { useDesignCost } from "@/features/designer/hooks/use-design-cost";
import type { TDesign } from "@/features/designer/model/design";
import { tagToDesign } from "@/features/designer/model/from-tag";
import { designerKeys } from "@/features/designer/query-keys";
import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import { gradeDesign, hasCostCheck, type TCostState, type TGrade, type TLab } from "../model/lab";
import { useNow } from "./use-now";

/** What the designer gets of a lab: everything but the solution. */
export type TLabBrief = Omit<TLab, "solution">;

/** A design's monthly cost as the checks take it, asked only when the lab has a cost requirement. */
export function useCostState(design: TDesign, needed: boolean): TCostState {
  const { cost, empty, updating } = useDesignCost(needed ? design : { ...design, components: [], connections: [] });
  if (!needed) return { unavailable: "No cost requirement" };
  if (empty) return { total: 0 };
  if (updating || cost.isPending) return { pending: true };
  if (cost.isError) return { unavailable: "The cost couldn't be asked." };
  if (cost.data?.total == null) return { unavailable: cost.data?.problem?.message ?? "No prices for this region." };
  return { total: Number(cost.data.total) };
}

/** A grade of the design as it is now; the lab is recorded as passed in the design the first time it all passes. */
export function useDesignGrade(lab: TLabBrief, design: TDesign, record: boolean): TGrade & { cost: TCostState } {
  const cost = useCostState(design, hasCostCheck(lab));
  const grade = gradeDesign(lab, design, cost);
  const labPassed = useCourseStore((s) => s.labPassed);
  const loaded = useCourseLoaded();
  useEffect(() => {
    if (record && loaded && grade.done) labPassed(lab.id, "design");
  }, [record, loaded, grade.done, labPassed, lab.id]);
  return { ...grade, cost };
}

/** The stack applied from the design (tagged Project = the design's name), read back as a design on demand. */
export function useDeployedStack(designName: string) {
  const [asked, setAsked] = useState(false);
  const stack = useQuery({
    queryKey: designerKeys.fromTag("Project", designName),
    queryFn: () => fetchTagDesign("Project", designName),
    enabled: asked,
    staleTime: 0,
  });
  // What a design can hold of it: a destroyed stack's terminated instances are still listed for a while, and left out.
  const read = stack.data ? tagToDesign(stack.data, designName).design : null;
  const deployed = read && read.components.length > 0 ? read : null;
  return {
    asked,
    stack,
    deployed,
    /** Nothing (still running) tagged Project = the design's name. */
    nothing: read !== null && read.components.length === 0,
    check: () => (asked ? void stack.refetch() : setAsked(true)),
  };
}

/** A practical exam's clock and grading. Null when the lab is done as practice. */
export function usePractical(practicalId: string | null) {
  const loaded = useCourseLoaded();
  const practical = useCourseStore((s) => (practicalId ? (s.practicals.find((p) => p.id === practicalId) ?? null) : null));
  const gradePractical = useCourseStore((s) => s.gradePractical);
  const practicalDeployed = useCourseStore((s) => s.practicalDeployed);
  const now = useNow(1000);
  if (!practicalId) return null;
  // 0 until the clock runs in the browser: not time up yet.
  const left = practical && now > 0 ? Math.max(0, new Date(practical.endsAt).getTime() - now) : practical ? Infinity : 0;
  return {
    loaded,
    /** The attempt; null while the store loads, or when it isn't in this browser. */
    attempt: practical,
    left,
    timeUp: left === 0,
    graded: Boolean(practical?.gradedAt),
    grade: (grade: TGrade) => practical && gradePractical(practical.id, { passed: grade.passed, total: grade.total }),
    deployed: (grade: TGrade) => practical && practicalDeployed(practical.id, { passed: grade.passed, total: grade.total }),
  };
}

/** "34:05": minutes and seconds left. */
export const clock = (ms: number) => {
  if (!Number.isFinite(ms)) return "-:--";
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
