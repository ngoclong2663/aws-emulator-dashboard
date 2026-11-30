"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { executeStatementApi } from "../api/dynamodb-api";
import { columnsFor, formatCell } from "../lib/attribute-values";
import { dynamodbKeys } from "../query-keys";
import { statementSchema } from "../schemas/dynamodb-schemas";
import type { TItem } from "../types";

const PAGE = 50;
const isRead = (statement: string) => /^\s*select\b/i.test(statement);

/** The statement is remembered with its result, so "Load more" can't continue an edited one. */
type TRun = { statement: string; items: TItem[]; nextToken: string | null };

function usePartiql() {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<TRun | null>(null);
  const run = useMutation({
    mutationFn: ({ statement, token }: { statement: string; token: string | null }) => executeStatementApi({ statement, limit: PAGE, nextToken: token }),
    onSuccess: (page, { statement, token }) => {
      setResult((current) => ({ statement, items: [...(token && current ? current.items : []), ...page.items], nextToken: page.nextToken }));
      if (!isRead(statement)) return queryClient.invalidateQueries({ queryKey: dynamodbKeys.all });
    },
    onError: (_err, { token }) => {
      if (!token) setResult(null);
    },
  });
  return { result, run };
}

export function PartiqlScreen() {
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const { result, run } = usePartiql();
  const error = invalid ?? (run.isError ? errorMessage(run.error, "The statement failed") : null);

  const submit = () => {
    const parsed = statementSchema.safeParse({ statement: text });
    if (!parsed.success) return setInvalid(parsed.error.issues[0]?.message ?? "Enter a statement");
    setInvalid(null);
    run.mutate({ statement: parsed.data.statement, token: null });
  };
  const { columns, hidden } = columnsFor(result?.items ?? [], [], 12);

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon DynamoDB", href: "/dynamodb" }, { label: "PartiQL editor" }]} />
      <ConsoleContainer level={1} title="PartiQL editor" description="SQL-like statements on your tables. INSERT, UPDATE and DELETE change data at once.">
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field>
            <FieldLabel htmlFor="statement">Statement</FieldLabel>
            <Textarea
              id="statement"
              rows={4}
              spellCheck={false}
              placeholder={`SELECT * FROM "orders" WHERE pk = 'cust#1'`}
              className="border-control font-mono text-[13px]"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
                e.preventDefault();
                submit();
              }}
            />
            <FieldDescription>Table names go in double quotes, text in single quotes. ⌘ or Ctrl + Enter runs it.</FieldDescription>
          </Field>
          <div>
            <ConsoleButton type="submit" variant="primary" disabled={run.isPending}>
              {run.isPending ? "Running…" : "Run"}
            </ConsoleButton>
          </div>
        </form>
      </ConsoleContainer>
      {error ? (
        <ConsoleAlert type="error" title="The statement failed">
          {error}
        </ConsoleAlert>
      ) : null}
      {result ? (
        <ConsoleContainer
          title="Result"
          counter={isRead(result.statement) ? `(${result.items.length}${result.nextToken ? "+" : ""})` : undefined}
          description={hidden > 0 ? `${pluralize(hidden, "more attribute")} not shown.` : undefined}
        >
          {result.items.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">{isRead(result.statement) ? "No items match." : "Done."}</p>
          ) : (
            <SimpleTable
              rows={result.items.map((item, index) => ({ item, index }))}
              keyOf={(r) => String(r.index)}
              empty=""
              columns={columns.map((name) => ({
                header: name,
                cell: (r: { item: TItem }) => (
                  <span className="block max-w-64 truncate" title={formatCell(r.item[name])}>
                    {r.item[name] ? formatCell(r.item[name]) : "-"}
                  </span>
                ),
              }))}
            />
          )}
          {result.nextToken ? (
            <div className="flex justify-center pt-4">
              <ConsoleButton disabled={run.isPending} onClick={() => run.mutate({ statement: result.statement, token: result.nextToken })}>
                {run.isPending ? "Loading…" : "Load more"}
              </ConsoleButton>
            </div>
          ) : null}
        </ConsoleContainer>
      ) : null}
    </PageContent>
  );
}
