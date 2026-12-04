"use client";

import { type ReactNode, useId } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { cn } from "@/lib/utils";

import type { TQuestion } from "../model/schema";
import { isRight } from "../model/score";
import { InlineText } from "./InlineText";

const PICK_WORDS: Record<number, string> = { 2: "TWO", 3: "THREE" };

type TQuestionCardProps = {
  number: number;
  question: TQuestion;
  /** The ticked options. */
  picks: number[];
  /** Show right and wrong on the options (after Submit, and on the results page). */
  marked: boolean;
  /** Absent: read-only (the results page). */
  onToggle?: (index: number) => void;
  onSubmit?: () => void;
  canSubmit?: boolean;
  onExplain?: () => void;
  /** Leave out the domain, task and services (exam mode: they would hint at the answer). */
  hideTags?: boolean;
  /** Below the options, e.g. the explanation on the results page. */
  children?: ReactNode;
};

function Verdict({ question, picks, marked }: { question: TQuestion; picks: number[]; marked: boolean }) {
  if (!marked) return null;
  if (picks.length === 0) return <StatusIndicator type="stopped">Not answered</StatusIndicator>;
  return isRight(question, picks) ? <StatusIndicator type="success">Correct</StatusIndicator> : <StatusIndicator type="error">Incorrect</StatusIndicator>;
}

/** One question in the test format: options as radio buttons or checkboxes, Submit, View explanation. */
export function QuestionCard({ number, question, picks, marked, onToggle, onSubmit, canSubmit, onExplain, hideTags = false, children }: TQuestionCardProps) {
  const name = useId();
  const multi = question.type === "multi";
  return (
    <ConsoleContainer
      title={`Question ${number}`}
      description={
        hideTags ? undefined : (
          <span className="text-xs">
            Domain {question.domain} · Task {question.task} · {question.services.join(", ")}
          </span>
        )
      }
      actions={<Verdict question={question} picks={picks} marked={marked} />}
    >
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-3 leading-6">
          <InlineText text={question.stem} />
          {multi ? <span className="font-bold"> (Select {PICK_WORDS[question.pick ?? 2]}.)</span> : null}
        </legend>
        <div className="flex flex-col gap-2">
          {question.options.map((o, i) => {
            const picked = picks.includes(i);
            const right = marked && o.correct;
            const wrong = marked && picked && !o.correct;
            return (
              <label
                key={o.text}
                className={cn(
                  "flex items-start gap-3 rounded-lg border px-3 py-2.5 leading-6",
                  onToggle ? "cursor-pointer hover:bg-accent" : "cursor-default",
                  right ? "border-positive bg-pill-positive" : wrong ? "border-negative bg-pill-negative" : "border-border",
                )}
              >
                <input
                  type={multi ? "checkbox" : "radio"}
                  name={name}
                  checked={picked}
                  disabled={!onToggle}
                  onChange={() => onToggle?.(i)}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <InlineText text={o.text} />
                </span>
                {right ? <span className="shrink-0 text-xs font-bold text-pill-positive-ink">{picked ? "Your answer, correct" : "Correct answer"}</span> : null}
                {wrong ? <span className="shrink-0 text-xs font-bold text-pill-negative-ink">Your answer</span> : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      {onSubmit || onExplain ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {onSubmit ? (
            <ConsoleButton disabled={!canSubmit} onClick={onSubmit}>
              Submit
            </ConsoleButton>
          ) : null}
          {onExplain ? (
            <ConsoleButton variant="link" onClick={onExplain}>
              View explanation
            </ConsoleButton>
          ) : null}
          {multi && onSubmit && !canSubmit && picks.length > 0 ? <span className="text-xs text-counter">Select {question.pick}.</span> : null}
        </div>
      ) : null}
      {children}
    </ConsoleContainer>
  );
}
