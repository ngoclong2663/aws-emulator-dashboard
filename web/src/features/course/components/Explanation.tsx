import Link from "next/link";

import type { TQuestion } from "../model/schema";
import type { TLessonLink } from "../model/types";
import { InlineText } from "./InlineText";

const linkClass = "text-link hover:text-link-hover hover:underline";

/** An option as quoted in a sentence: without its own full stop. */
const quoted = (text: string) => text.replace(/\.$/u, "");

/** A short label for a reference link: the page's last path segment, readable. */
function refLabel(url: string): string {
  const u = new URL(url);
  const last = u.pathname.split("/").filter(Boolean).at(-1) ?? u.hostname;
  return `${u.hostname.replace(/^www\./u, "")}: ${last.replace(/\.html?$/u, "").replace(/[-_]/gu, " ")}`;
}

/**
 * The test format: what the question is about, then CORRECT for each right option and INCORRECT
 * with its reason for each wrong one, then the references.
 */
export function Explanation({ question, lesson }: { question: TQuestion; lesson?: TLessonLink }) {
  const multi = question.type === "multi";
  return (
    <div className="flex flex-col gap-3 leading-6">
      <p>
        <InlineText text={question.explanation} />
      </p>
      <ul className="flex flex-col gap-2">
        {question.options
          .filter((o) => o.correct)
          .map((o) => (
            <li key={o.text}>
              <span className="font-bold text-positive">CORRECT: </span>&ldquo;<InlineText text={quoted(o.text)} />&rdquo; is {multi ? "a" : "the"} correct answer. <InlineText text={o.why} />
            </li>
          ))}
        {question.options
          .filter((o) => !o.correct)
          .map((o) => (
            <li key={o.text}>
              <span className="font-bold text-negative">INCORRECT: </span>&ldquo;<InlineText text={quoted(o.text)} />&rdquo; is incorrect. <InlineText text={o.why} />
            </li>
          ))}
      </ul>
      <div>
        <p className="font-bold">References</p>
        <ul className="mt-1 flex flex-col gap-0.5">
          {question.refs.map((r) => (
            <li key={r}>
              <a href={r} target="_blank" rel="noreferrer" className={linkClass}>
                {refLabel(r)}
              </a>
            </li>
          ))}
        </ul>
      </div>
      {lesson ? (
        <p>
          Read again:{" "}
          <Link href={lesson.href} className={linkClass}>
            {lesson.title}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
