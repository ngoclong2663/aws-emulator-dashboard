"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";

import { costView, money, perUnit, type TCostLineRow, type TCostRateRow, type TCostRow, usage } from "../lib/cost";
import { typeLabel } from "../lib/labels";
import type { TCostProblemCode, TTagCost } from "../types";

const PROBLEM_TITLES: Record<TCostProblemCode, string> = {
  NO_CREDENTIALS: "No AWS credentials",
  NO_PRICES: "No prices for this region",
  ACCESS_DENIED: "AWS refused the credentials",
  PRICE_LIST_FAILED: "No prices right now",
};

const none = <span className="text-muted-foreground">-</span>;

const sourceText = (c: Pick<TTagCost, "source" | "savedOn">) =>
  c.source === "aws" ? ", from AWS's Price List API" : c.source === "saved" ? `, from AWS's public price list saved on ${c.savedOn}` : "";

function ResourceCell({ row }: { row: TCostRow }) {
  const name = <span className="inline-block max-w-56 whitespace-normal [overflow-wrap:anywhere]">{row.name}</span>;
  return (
    <div className="flex flex-col">
      {row.href ? (
        <Link href={row.href} className="font-bold text-link hover:text-link-hover hover:underline">
          {name}
        </Link>
      ) : (
        name
      )}
      <span className="text-sm text-muted-foreground">{typeLabel(row.type)}</span>
    </div>
  );
}

type CostReportProps = {
  cost: Omit<TTagCost, "items">;
  rows: TCostRow[];
  /** What the estimate counts and leaves out, under the tables. */
  disclaimer: ReactNode;
};

/** A monthly estimate: the total, monthly charges per resource, prices paid per use, what is free or not priced. */
export function CostReport({ cost: c, rows, disclaimer }: CostReportProps) {
  const { lines, rates, free, unpriced } = costView(rows);
  return (
    <div className="flex flex-col gap-4">
      {c.problem ? (
        <ConsoleAlert type="warning" title={PROBLEM_TITLES[c.problem.code]}>
          <p>{c.problem.message}</p>
          {c.problem.code === "NO_CREDENTIALS" || c.problem.code === "NO_PRICES" ? (
            <p className="mt-1">
              For example: <code className="font-mono text-[13px]">make prices</code> or <code className="font-mono text-[13px]">AWS_PROFILE=my-profile make be</code>. The
              resources are listed below without prices.
            </p>
          ) : null}
          {c.source === "saved" ? <p className="mt-1">Saved prices from {c.savedOn} are shown instead.</p> : null}
        </ConsoleAlert>
      ) : null}
      {c.unpriced > 0 ? (
        <ConsoleAlert type="info">
          {c.unpriced === 1 ? "1 charge has" : `${c.unpriced} charges have`} no price in AWS&apos;s price list, and {c.unpriced === 1 ? "isn't" : "aren't"} in the total.
        </ConsoleAlert>
      ) : null}

      <ConsoleContainer
        title="Estimated monthly cost"
        description={`On-demand prices in ${c.region}, ${c.hoursPerMonth} hours a month${sourceText(c)}.`}
      >
        <p className="num text-3xl font-bold text-foreground" data-testid="cost-total">
          {c.total === null ? "-" : money(c.total)}
        </p>
      </ConsoleContainer>

      <ConsoleContainer title="Monthly charges" counter={`(${lines.length})`} footer={c.total === null ? undefined : <p className="text-right font-bold">Total {money(c.total)}</p>}>
        <SimpleTable<TCostLineRow>
          rows={lines}
          keyOf={(r) => r.key}
          empty="No resource has a monthly charge."
          columns={[
            { header: "Resource", cell: (r) => (r.first ? <ResourceCell row={r.row} /> : null) },
            {
              header: "Charge",
              cell: (r) => (
                <div className="flex max-w-72 flex-col whitespace-normal">
                  <span>{r.line.label}</span>
                  {r.first && r.row.note ? <span className="text-sm text-muted-foreground">{r.row.note}</span> : null}
                </div>
              ),
            },
            { header: "Usage", numeric: true, cell: (r) => usage(r.line.quantity, r.line.unit) },
            { header: "Price", numeric: true, cell: (r) => (r.line.unitPrice === null ? none : perUnit(r.line.unitPrice, r.line.unit)) },
            { header: "Monthly", numeric: true, cell: (r) => (r.line.monthly === null ? none : money(r.line.monthly)) },
          ]}
        />
      </ConsoleContainer>

      <ConsoleContainer title="Paid per use" counter={`(${rates.length})`} description="Not in the total: what these cost depends on how much they're used.">
        <SimpleTable<TCostRateRow>
          rows={rates}
          keyOf={(r) => r.key}
          empty="Nothing here is paid per use."
          columns={[
            { header: "Resource", cell: (r) => <ResourceCell row={r.row} /> },
            { header: "Charge", cell: (r) => r.rate.label },
            { header: "Price", numeric: true, cell: (r) => (r.rate.unitPrice === null ? none : perUnit(r.rate.unitPrice, r.rate.unit)) },
          ]}
        />
      </ConsoleContainer>

      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        {free.length ? <p>No charge of their own: {free.join(", ")}.</p> : null}
        {unpriced.map((r) => (
          <p key={r.key}>
            Not priced: {r.name} ({typeLabel(r.type)}). {r.note}
          </p>
        ))}
        {disclaimer}
      </div>
    </div>
  );
}
