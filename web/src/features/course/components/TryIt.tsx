import Link from "next/link";
import { z } from "zod";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";

import { InlineText } from "./InlineText";

/** A ```tryit block in a lesson: JSON with a title, the console page to open, and the steps. */
export const tryItSchema = z.object({
  title: z.string().min(1),
  /** A console page: starts with "/". */
  href: z.string().startsWith("/"),
  steps: z.array(z.union([z.string().min(1), z.object({ text: z.string().min(1), code: z.string().min(1) })])).min(1),
  note: z.string().optional(),
});

export const linkButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-link bg-background px-4 font-bold text-link hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className="relative min-w-0">
      <pre tabIndex={0} aria-label={label} className="overflow-x-auto rounded-lg bg-raised py-2.5 pr-11 pl-3 font-mono text-[13px] leading-5">
        {code}
      </pre>
      <div className="absolute top-1 right-1">
        <CopyText value={code} label={label.toLowerCase()} iconOnly />
      </div>
    </div>
  );
}

/** Parses the block's JSON; a mistake throws, so the build fails rather than a learner seeing it. */
export function TryIt({ source }: { source: string }) {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch (err) {
    throw new Error(`Course content: a tryit block isn't JSON: ${(err as Error).message}`);
  }
  const parsed = tryItSchema.safeParse(json);
  if (!parsed.success) throw new Error(`Course content: a tryit block: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const t = parsed.data;
  return (
    <ConsoleContainer
      className="my-5"
      title={`Try it: ${t.title}`}
      actions={
        <Link href={t.href} className={linkButtonClass}>
          Open the page
        </Link>
      }
    >
      <ol className="flex list-decimal flex-col gap-2 pl-5 leading-6">
        {t.steps.map((s, i) =>
          typeof s === "string" ? (
            <li key={i}>
              <InlineText text={s} />
            </li>
          ) : (
            <li key={i} className="flex flex-col gap-2">
              <span>
                <InlineText text={s.text} />
              </span>
              <CodeBlock code={s.code} label={`Commands for step ${i + 1}`} />
            </li>
          ),
        )}
      </ol>
      {t.note ? (
        <p className="mt-3 text-muted-foreground">
          <InlineText text={t.note} />
        </p>
      ) : null}
    </ConsoleContainer>
  );
}
