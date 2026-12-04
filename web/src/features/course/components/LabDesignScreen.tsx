"use client";

import { DesignScreen } from "@/features/designer/components/DesignScreen";
import type { TDesignView } from "@/features/designer/lib/links";

import type { TLabBrief } from "../hooks/use-lab-checklist";
import { LabChecklist } from "./LabChecklist";

type TLabDesignScreenProps = { name: string; view: TDesignView; lab: TLabBrief; practicalId: string | null };

/** The designer with a lab's requirements above the tabs (`/designer/view?name=…&lab=…`). */
export function LabDesignScreen({ name, view, lab, practicalId }: TLabDesignScreenProps) {
  const keep: Record<string, string> = practicalId ? { lab: lab.id, practical: practicalId } : { lab: lab.id };
  return <DesignScreen name={name} view={view} keep={keep} banner={(design) => <LabChecklist lab={lab} design={design} practicalId={practicalId} />} />;
}
