import { useRouter } from "next/navigation";

import { designHref } from "@/features/designer/lib/links";
import { emptyDesign, type TDesign } from "@/features/designer/model/design";
import { useCourseLoaded, useCourseStore } from "@/store/course-store";
import { useDesignerStore, useDesignsLoaded } from "@/store/designer-store";

import { examDesignName, labDesignName } from "../lib/links";
import { useNow } from "./use-now";

type TLabStart = { id: string; region: TDesign["region"] };

/** A lab's page: its design in the designer (lab-<id>), whether it passed, and its solution as a design. */
export function useLab(lab: TLabStart) {
  const router = useRouter();
  const designsLoaded = useDesignsLoaded();
  const courseLoaded = useCourseLoaded();
  const loaded = designsLoaded && courseLoaded;
  const name = labDesignName(lab.id);
  const exists = useDesignerStore((s) => s.designs.some((d) => d.design.name === name));
  const add = useDesignerStore((s) => s.add);
  const remove = useDesignerStore((s) => s.remove);
  const progress = useCourseStore((s) => s.labs[lab.id]);
  const open = (design: string) => router.push(designHref(design, "design", { lab: lab.id }));
  return {
    loaded,
    name,
    exists,
    progress,
    start: () => {
      if (!exists) add(emptyDesign(name, lab.region));
      open(name);
    },
    /** An empty design again; the lab's progress is kept. */
    startOver: () => {
      remove(name);
      add(emptyDesign(name, lab.region));
      open(name);
    },
    /** The solution as a design of its own (sol-<id>), with the lab's requirements above it. */
    openSolution: (solution: TDesign) => {
      const sol = `sol-${lab.id}`;
      remove(sol);
      add({ ...solution, name: sol });
      open(sol);
    },
  };
}

/** A practical exam: a new attempt with a fresh design (exam-<id>), or the one still running. */
export function usePracticalStart(lab: TLabStart & { minutes: number }) {
  const router = useRouter();
  const designsLoaded = useDesignsLoaded();
  const courseLoaded = useCourseLoaded();
  const loaded = designsLoaded && courseLoaded;
  const practicals = useCourseStore((s) => s.practicals);
  const startPractical = useCourseStore((s) => s.startPractical);
  const add = useDesignerStore((s) => s.add);
  const remove = useDesignerStore((s) => s.remove);
  const name = examDesignName(lab.id);
  // An attempt stops running when its time is up.
  const now = useNow(5000);
  const running = practicals.find((p) => p.lab === lab.id && !p.gradedAt && new Date(p.endsAt).getTime() > now) ?? null;
  const open = (practical: string) => router.push(designHref(name, "design", { lab: lab.id, practical }));
  return {
    loaded,
    running,
    attempts: practicals.filter((p) => p.lab === lab.id),
    start: () => {
      const id = startPractical(lab.id, lab.minutes);
      remove(name);
      add(emptyDesign(name, lab.region));
      open(id);
    },
    resume: () => running && open(running.id),
    /** A graded attempt, to check its deployed stack again. */
    review: (practical: string) => open(practical),
  };
}
