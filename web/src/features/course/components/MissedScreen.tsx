"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";

import type { TSetIndex } from "../content";
import { type TMissedRow, useMissed } from "../hooks/use-missed";
import { COURSE_HREF, missedHref } from "../lib/links";
import { RIGHT_TO_CLEAR } from "../model/missed";
import type { TAnswerKey } from "../model/score";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

/** The missed-question deck: each quiz and practice exam with questions to answer again. */
export function MissedScreen({ sets, answerKey }: { sets: TSetIndex[]; answerKey: TAnswerKey }) {
  const m = useMissed(sets, answerKey);
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: "Missed questions" }]} />
      <ConsoleContainer
        level={1}
        title="Missed questions"
        counter={m.loaded ? `(${m.total})` : undefined}
        description={
          <span className="block max-w-[75ch]">
            {`A question you answer wrong comes back here until you answer it right in ${RIGHT_TO_CLEAR} separate attempts. In a quiz your first answer counts, so submitting again after seeing it marked doesn't clear it; in exam mode, your final answer.`}
          </span>
        }
      />
      <ConsoleContainer title="By quiz and exam">
        {!m.loaded ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <SimpleTable<TMissedRow>
            rows={m.rows}
            keyOf={(r) => r.id}
            empty="No missed questions. Take a quiz or a practice exam: what you miss comes back here."
            columns={[
              { header: "Quiz or exam", cell: (r) => r.title },
              { header: "Missed", numeric: true, cell: (r) => r.missed },
              { header: "Right once since", numeric: true, cell: (r) => r.halfway },
              {
                header: "Actions",
                cell: (r) => (
                  <div className="flex justify-end">
                    <Link href={missedHref(r.id)} className={linkClass}>
                      Practise these
                    </Link>
                  </div>
                ),
              },
            ]}
          />
        )}
      </ConsoleContainer>
    </PageContent>
  );
}
