"use client";

import { useEffect } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import type { TDesign } from "@/features/designer/model/design";
import { useCourseStore } from "@/store/course-store";

import { clock, type TLabBrief, useDeployedStack, useDesignGrade, usePractical } from "../hooks/use-lab-checklist";
import { labDesignName, labHref, PRACTICAL_HREF } from "../lib/links";
import type { TCheckResult, TGrade } from "../model/lab";
import { InlineText } from "./InlineText";

const isPricing = (g: TGrade) => g.results.some((r) => r.status === "unknown" && r.detail === "Pricing…");

function Status({ result, hidden }: { result: TCheckResult | undefined; hidden?: boolean }) {
  if (hidden) return <span className="text-counter">Graded at the end</span>;
  if (!result) return <span className="text-counter">-</span>;
  return (
    <div className="flex flex-col gap-0.5">
      {result.status === "pass" ? (
        <StatusIndicator type="success">Met</StatusIndicator>
      ) : result.status === "unknown" ? (
        <StatusIndicator type="pending">Not known yet</StatusIndicator>
      ) : (
        <StatusIndicator type="stopped">Not yet</StatusIndicator>
      )}
      {result.detail ? <span className="text-xs text-counter">{result.detail}</span> : null}
    </div>
  );
}

type TLabChecklistProps = { lab: TLabBrief; design: TDesign; practicalId: string | null };

/** Above the designer's tabs: the lab's requirements, ticked as the design changes, and the deployed stack's check. */
export function LabChecklist({ lab, design, practicalId }: TLabChecklistProps) {
  const practical = usePractical(practicalId);
  const attempt = practical?.attempt ?? null;
  const hide = practical !== null && !practical.graded;
  // Only the lab's own design counts (not the solution opened as a design, say).
  const counts = practical === null && design.name === labDesignName(lab.id);
  const grade = useDesignGrade(lab, design, counts);
  const stack = useDeployedStack(design.name);
  // Until the stack is read, an empty design (priced at nothing): its column shows only once it is.
  const deployedGrade = useDesignGrade(lab, stack.deployed ?? { ...design, components: [], connections: [] }, false);
  const showDeployed = stack.deployed !== null && !hide;
  const progress = useCourseStore((s) => s.labs[lab.id]);
  const labPassed = useCourseStore((s) => s.labPassed);

  const pricing = isPricing(grade);
  const deployedSettled = stack.deployed !== null && !stack.stack.isFetching && !isPricing(deployedGrade);

  // Time's up: grade what's there, once the cost is known.
  const gradeNow = Boolean(practical && attempt && !practical.graded && practical.timeUp && !pricing);
  useEffect(() => {
    if (gradeNow) practical?.grade(grade);
    // Once, when it becomes due: `practical` and `grade` are rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeNow]);

  // The deployed stack passed: remember it (a lab), or score it (a graded practical exam). Keyed on numbers, so a store write doesn't run it again.
  const graded = practical?.graded ?? false;
  const stored = attempt?.deployed ? `${attempt.deployed.passed}/${attempt.deployed.total}` : null;
  const current = `${deployedGrade.passed}/${deployedGrade.total}`;
  useEffect(() => {
    if (!deployedSettled) return;
    if (practical && graded && stored !== current) practical.deployed(deployedGrade);
    else if (counts && deployedGrade.done) labPassed(lab.id, "deployed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deployedSettled, graded, stored, current, counts, labPassed, lab.id]);

  return (
    <ConsoleContainer
      className="mb-4"
      title={practical ? `Practical exam: ${lab.title}` : `Lab: ${lab.title}`}
      description={
        hide ? (
          <span>
            Design it to meet every requirement, then press <span className="font-bold">Finish and grade</span>.{" "}
            <span className="num font-bold text-foreground">{clock(practical.left)}</span> left.
          </span>
        ) : (
          <span>
            {grade.passed} of {grade.total} requirements met in the design.{" "}
            <Link href={practical ? PRACTICAL_HREF : labHref(lab.id)} className="text-link hover:underline">
              {practical ? "Back to the practical exam" : "The scenario and how to apply it"}
            </Link>
          </span>
        )
      }
      actions={
        hide ? (
          <ConsoleButton variant="primary" disabled={pricing || !attempt} onClick={() => practical.grade(grade)}>
            Finish and grade
          </ConsoleButton>
        ) : (
          <ConsoleButton disabled={stack.stack.isFetching} onClick={stack.check}>
            {stack.stack.isFetching ? "Reading the stack…" : "Check my deployed stack"}
          </ConsoleButton>
        )
      }
    >
      {practical && practical.loaded && !attempt ? (
        <ConsoleAlert type="warning" title="This practical exam isn't in this browser" className="mb-3">
          Start one from the{" "}
          <Link href={PRACTICAL_HREF} className="font-bold text-link hover:underline">
            practical exam page
          </Link>
          .
        </ConsoleAlert>
      ) : null}
      {attempt?.design ? (
        <ConsoleAlert
          type={attempt.design.passed === attempt.design.total ? "info" : "warning"}
          title={`Graded: ${attempt.design.passed} / ${attempt.design.total} requirements met in the design`}
          className="mb-3"
        >
          {attempt.deployed ? `Deployed stack: ${attempt.deployed.passed} / ${attempt.deployed.total}.` : "Apply the Terraform and check your deployed stack to grade what you built, too."}
        </ConsoleAlert>
      ) : null}
      {stack.nothing ? (
        <ConsoleAlert type="warning" title={`Nothing is deployed with the tag Project = ${design.name}`} className="mb-3">
          Apply the design first: on the Terraform tab, download it, unzip it in the console&apos;s repository and run{" "}
          <code className="font-mono text-[13px]">make tf-apply TF_DIR=design-{design.name}</code>. Then check again.
        </ConsoleAlert>
      ) : null}
      {stack.stack.isError ? (
        <ConsoleAlert type="error" title="The stack couldn't be read" className="mb-3">
          {stack.stack.error.message}
        </ConsoleAlert>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th className="border-b border-border px-3 py-2 font-bold">Requirement</th>
              <th className="w-52 border-b border-border px-3 py-2 font-bold">In the design</th>
              {showDeployed ? <th className="w-52 border-b border-border px-3 py-2 font-bold">Deployed</th> : null}
            </tr>
          </thead>
          <tbody>
            {lab.requirements.map((r, i) => {
              const result = grade.results[i];
              return (
                <tr key={r.text}>
                  <td className="border-b border-rule px-3 py-2 align-top leading-6">
                    <InlineText text={r.text} />
                    {r.hint && !hide && result?.status === "fail" ? (
                      <p className="text-xs text-counter">
                        Hint: <InlineText text={r.hint} />
                      </p>
                    ) : null}
                  </td>
                  <td className="border-b border-rule px-3 py-2 align-top">
                    <Status result={result} hidden={hide} />
                  </td>
                  {showDeployed ? (
                    <td className="border-b border-rule px-3 py-2 align-top">
                      <Status result={deployedGrade.results[i]} />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!practical && grade.done ? (
        <p className="mt-3">
          <StatusIndicator type="success">Every requirement is met in the design.</StatusIndicator>{" "}
          {progress?.deployedAt ? "The deployed stack passed too." : "Now apply it (Terraform tab) and check your deployed stack."}
        </p>
      ) : null}
    </ConsoleContainer>
  );
}
