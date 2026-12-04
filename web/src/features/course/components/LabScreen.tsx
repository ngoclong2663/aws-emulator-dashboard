"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { FormDialog } from "@/components/console/FormDialog";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import type { TDesign } from "@/features/designer/model/design";
import { formatDateTime } from "@/lib/format";

import { useLab } from "../hooks/use-lab";
import { COURSE_HREF } from "../lib/links";
import { InlineText } from "./InlineText";

export type TLabPageData = {
  id: string;
  title: string;
  minutes: number;
  region: TDesign["region"];
  unit: { label: string; href: string | null };
  tasks: { id: string; name: string }[];
  requirements: string[];
  solution: TDesign;
};


/** A lab: the scenario, its requirements, how it's checked, and the solution once the design passes. */
export function LabScreen({ lab, scenario, solutionNotes }: { lab: TLabPageData; scenario: ReactNode; solutionNotes: ReactNode }) {
  const l = useLab(lab);
  const [confirming, setConfirming] = useState(false);
  return (
    <PageContent>
      <ConsoleBreadcrumbs
        items={[{ label: "Architecture course", href: COURSE_HREF }, ...(lab.unit.href ? [{ label: lab.unit.label, href: lab.unit.href }] : []), { label: `Lab: ${lab.title}` }]}
      />
      <ConsoleContainer
        level={1}
        title={`Lab: ${lab.title}`}
        description={
          <span>
            {lab.unit.label} · about <span className="num">{lab.minutes}</span> minutes · Region <span className="font-mono text-[13px]">{lab.region}</span>
          </span>
        }
        actions={
          l.loaded ? (
            <div className="flex flex-wrap gap-2">
              {l.exists ? <ConsoleButton onClick={() => setConfirming(true)}>Start over</ConsoleButton> : null}
              <ConsoleButton variant="primary" onClick={l.start}>
                {l.exists ? "Continue in the designer" : "Start the lab"}
              </ConsoleButton>
            </div>
          ) : null
        }
      >
        <div className="flex flex-col gap-3">
          <div>
            <p className="font-bold">Exam task statements</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {lab.tasks.map((t) => (
                <li key={t.id}>
                  <span className="num">{t.id}</span> {t.name}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span>
              <span className="font-bold">Design: </span>
              {!l.loaded ? null : l.progress?.designAt ? (
                <StatusIndicator type="success">{`Passed ${formatDateTime(l.progress.designAt)}`}</StatusIndicator>
              ) : (
                <StatusIndicator type="stopped">Not yet</StatusIndicator>
              )}
            </span>
            <span>
              <span className="font-bold">Deployed stack: </span>
              {!l.loaded ? null : l.progress?.deployedAt ? (
                <StatusIndicator type="success">{`Passed ${formatDateTime(l.progress.deployedAt)}`}</StatusIndicator>
              ) : (
                <StatusIndicator type="stopped">Not yet</StatusIndicator>
              )}
            </span>
          </div>
        </div>
      </ConsoleContainer>

      <ConsoleContainer title="Scenario">
        <div className="max-w-[65ch]">{scenario}</div>
      </ConsoleContainer>

      <ConsoleContainer title="Requirements" counter={`(${lab.requirements.length})`} description="The designer ticks each one as your design meets it.">
        <ol className="flex max-w-[65ch] list-decimal flex-col gap-1 pl-6">
          {lab.requirements.map((r) => (
            <li key={r} className="leading-6">
              <InlineText text={r} />
            </li>
          ))}
        </ol>
      </ConsoleContainer>

      <ConsoleContainer title="How it's checked">
        <ol className="flex max-w-[65ch] list-decimal flex-col gap-2 pl-6 leading-6">
          <li>
            <span className="font-bold">Design it.</span> Press <span className="font-bold">Start the lab</span>: the designer opens a design named{" "}
            <span className="font-mono text-[13px]">{l.name}</span> with the requirements above it, ticked as you add components and connections.
          </li>
          <li>
            <span className="font-bold">Deploy it.</span> On the designer&apos;s Terraform tab, download the design, unzip it in the console&apos;s repository and run{" "}
            <code className="font-mono text-[13px]">make tf-apply TF_DIR=design-{l.name}</code>. It goes to the emulator, never to AWS.
          </li>
          <li>
            <span className="font-bold">Check what you built.</span> Press <span className="font-bold">Check my deployed stack</span> in the designer: the console reads back
            every resource tagged <span className="font-mono text-[13px]">Project = {l.name}</span> and runs the same checks on it.
          </li>
        </ol>
      </ConsoleContainer>

      <ConsoleContainer title="Solution">
        {!l.loaded ? null : l.progress?.designAt ? (
          <div className="flex max-w-[65ch] flex-col gap-3">
            {solutionNotes}
            <div>
              <ConsoleButton onClick={() => l.openSolution(lab.solution)}>Open the solution as a design</ConsoleButton>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">Shown once your design meets every requirement. There is more than one right answer: the checks grade what the scenario asks for, not one exact design.</p>
        )}
      </ConsoleContainer>

      {confirming ? (
        <FormDialog
          title="Start the lab over?"
          description={
            <>
              The design <span className="font-mono">{l.name}</span> is replaced by an empty one. What you passed stays recorded.
            </>
          }
          submitLabel="Start over"
          pending={false}
          onSubmit={(e) => {
            e.preventDefault();
            setConfirming(false);
            l.startOver();
          }}
          onClose={() => setConfirming(false)}
        >
          <p>
            A stack you already applied stays in the emulator until you run <code className="font-mono text-[13px]">make tf-destroy TF_DIR=design-{l.name}</code>.
          </p>
        </FormDialog>
      ) : null}
    </PageContent>
  );
}
