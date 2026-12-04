"use client";

import type { ReactNode } from "react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import type { TDesign } from "@/features/designer/model/design";
import { formatDateTime } from "@/lib/format";
import type { TPractical } from "@/store/course-store";

import { useLab, usePracticalStart } from "../hooks/use-lab";
import { COURSE_HREF, examDesignName } from "../lib/links";
import { InlineText } from "./InlineText";

export type TPracticalLab = {
  id: string;
  title: string;
  minutes: number;
  region: TDesign["region"];
  unitLabel: string;
  requirements: string[];
  solution: TDesign;
  scenario: ReactNode;
  solutionNotes: ReactNode;
};

const score = (s: TPractical["design"]) => (s ? `${s.passed} / ${s.total}` : "-");

function PracticalLab({ lab }: { lab: TPracticalLab }) {
  const p = usePracticalStart(lab);
  const solution = useLab(lab);
  const graded = p.attempts.some((a) => a.gradedAt);
  const name = examDesignName(lab.id);
  return (
    <>
      <ConsoleContainer
        title={lab.title}
        description={
          <span>
            <span className="num">{lab.minutes}</span> minutes · {lab.requirements.length} requirements · Region <span className="font-mono text-[13px]">{lab.region}</span> · {lab.unitLabel}
          </span>
        }
        actions={
          p.loaded ? (
            p.running ? (
              <ConsoleButton variant="primary" onClick={p.resume}>
                Resume the exam
              </ConsoleButton>
            ) : (
              <ConsoleButton variant="primary" onClick={p.start}>
                {p.attempts.length ? "Start a new attempt" : "Start the exam"}
              </ConsoleButton>
            )
          ) : null
        }
      >
        <div className="flex max-w-[65ch] flex-col gap-3">
          {lab.scenario}
          <div>
            <p className="font-bold">Requirements</p>
            <ol className="mt-1 flex list-decimal flex-col gap-1 pl-6 leading-6">
              {lab.requirements.map((r) => (
                <li key={r}>
                  <InlineText text={r} />
                </li>
              ))}
            </ol>
          </div>
          <p className="text-muted-foreground">
            The clock starts when you press Start, and a new attempt starts from an empty design named <span className="font-mono text-[13px]">{name}</span>. Nothing is ticked
            until you finish: then the design is graded, and you can apply it with <code className="font-mono text-[13px]">make tf-apply TF_DIR=design-{name}</code> and grade
            the deployed stack too.
          </p>
        </div>
      </ConsoleContainer>

      <ConsoleContainer title="Attempts" counter={p.loaded ? `(${p.attempts.length})` : undefined} description="Newest first. Open a graded attempt to check its deployed stack again.">
        <SimpleTable<TPractical>
          rows={p.loaded ? p.attempts : []}
          keyOf={(a) => a.id}
          empty={p.loaded ? "No attempt yet." : "Loading…"}
          columns={[
            { header: "Started", cell: (a) => formatDateTime(a.startedAt) },
            {
              header: "Status",
              cell: (a) =>
                a.gradedAt ? (
                  <StatusIndicator type="success">Graded</StatusIndicator>
                ) : a.id === p.running?.id ? (
                  <StatusIndicator type="pending">Running</StatusIndicator>
                ) : (
                  <StatusIndicator type="stopped">Time up, not graded</StatusIndicator>
                ),
            },
            { header: "Design", numeric: true, cell: (a) => score(a.design) },
            { header: "Deployed stack", numeric: true, cell: (a) => score(a.deployed) },
            {
              header: "Actions",
              // Time ran out away from the designer: opening it grades what the design holds.
              cell: (a) => (
                <ConsoleButton variant="link" onClick={() => p.review(a.id)}>
                  {a.gradedAt || a.id === p.running?.id ? "Open" : "Open and grade"}
                </ConsoleButton>
              ),
            },
          ]}
        />
      </ConsoleContainer>

      <ConsoleContainer title="Solution">
        {!p.loaded ? null : graded ? (
          <div className="flex max-w-[65ch] flex-col gap-3">
            {lab.solutionNotes}
            <div>
              <ConsoleButton onClick={() => solution.openSolution(lab.solution)}>Open the solution as a design</ConsoleButton>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">Shown once an attempt is graded.</p>
        )}
      </ConsoleContainer>
    </>
  );
}

/** The practical exam: a lab under a time limit, graded at the end, on the design and then on the deployed stack. */
export function PracticalScreen({ labs }: { labs: TPracticalLab[] }) {
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: "Practical exam" }]} />
      <ConsoleContainer
        level={1}
        title="Practical exam"
        description={
          <span className="block max-w-[65ch]">
            The written exam asks you to pick a design; this one asks you to build it. Read the scenario, design it in the designer before the time runs out, then deploy it
            to the emulator and grade what you built. The real exam has no practical part: this is practice for thinking like the questions do.
          </span>
        }
      />
      {labs.map((lab) => (
        <PracticalLab key={lab.id} lab={lab} />
      ))}
    </PageContent>
  );
}
