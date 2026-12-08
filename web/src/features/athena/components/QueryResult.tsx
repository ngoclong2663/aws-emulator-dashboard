"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/form-errors";

import { useQueryExecution, useStopQuery } from "../hooks/use-athena";
import { bytesText, queryHref } from "../lib/athena";
import type { TQuery } from "../types";
import { CheckList, linkClass, none, QueryState, secondsText } from "./parts";

type TRow = { cells: (string | null)[]; i: number };

function Rows({ query, page, onNext, onPrevious, fetching }: { query: TQuery; page: number; onNext: () => void; onPrevious: () => void; fetching: boolean }) {
  const results = query.results;
  if (!results) return null;
  if (!results.columns.length) return <p className="text-sm">The statement returned no columns.</p>;
  return (
    <div className="flex flex-col gap-2">
      <SimpleTable<TRow>
        rows={results.rows.map((cells, i) => ({ cells, i }))}
        keyOf={(r) => String(r.i)}
        empty="No rows."
        columns={results.columns.map((c, ci) => ({
          header: c.name || `_col${ci}`,
          cell: (r: TRow) =>
            r.cells[ci] === null || r.cells[ci] === undefined ? (
              none
            ) : (
              <span className="block max-w-80 truncate" title={r.cells[ci] ?? ""}>
                {r.cells[ci]}
              </span>
            ),
        }))}
      />
      {page > 0 || results.next ? (
        <div className="flex items-center justify-end gap-2">
          <span className="text-sm text-muted-foreground">Page {page + 1}</span>
          <ConsoleButton disabled={page === 0 || fetching} onClick={onPrevious}>
            Previous
          </ConsoleButton>
          <ConsoleButton disabled={!results.next || fetching} onClick={onNext}>
            Next
          </ConsoleButton>
        </div>
      ) : null}
    </div>
  );
}

/** A query's verdict, checks and rows, paged 500 at a time. Give it key={id}. */
export function QueryResult({ id, showLink = true }: { id: string; showLink?: boolean }) {
  const [tokens, setTokens] = useState<string[]>([]);
  const query = useQueryExecution(id, tokens[tokens.length - 1] ?? "");
  const stop = useStopQuery();
  const q = query.data;
  if (query.isError)
    return (
      <ConsoleAlert type="error" title="Couldn't load the query">
        {errorMessage(query.error, "Athena refused")}
      </ConsoleAlert>
    );
  if (!q) return <Skeleton className="h-32 w-full rounded-container" />;
  const running = q.state === "QUEUED" || q.state === "RUNNING";
  const rows = q.results ? `${q.results.rows.length.toLocaleString("en-US")}${q.results.next ? "+" : ""}` : null;
  return (
    <ConsoleContainer
      title="Result"
      counter={rows && q.results?.columns.length ? `(${rows})` : undefined}
      description={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <QueryState state={q.state} />
          <span>Run time {secondsText(q.durationMs)}</span>
          <span>Scanned {bytesText(q.bytes)}</span>
          {showLink ? (
            <Link href={queryHref(q.id)} className={linkClass}>
              Query details
            </Link>
          ) : null}
        </span>
      }
      actions={
        running ? (
          <ConsoleButton
            disabled={stop.isPending}
            onClick={() => stop.mutate(q.id, { onSuccess: () => toast.success("Query cancelled"), onError: (e) => toast.error(errorMessage(e, "Athena refused to stop the query")) })}
          >
            Cancel
          </ConsoleButton>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <p aria-label="Verdict" className="max-w-[75ch] font-bold">
            {q.verdict}
          </p>
          {q.checks.length ? <CheckList checks={q.checks} label="Checks for this query" /> : null}
        </div>
        <Rows
          query={q}
          page={tokens.length}
          fetching={query.isFetching}
          onNext={() => q.results?.next && setTokens([...tokens, q.results.next])}
          onPrevious={() => setTokens(tokens.slice(0, -1))}
        />
      </div>
    </ConsoleContainer>
  );
}
