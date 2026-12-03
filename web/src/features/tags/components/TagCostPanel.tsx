"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";

import { type TCostLineRow, type TCostRateRow, useTagCostView } from "../hooks/use-tag-cost";
import { money, perUnit, usage } from "../lib/cost";
import { hrefOf, typeLabel } from "../lib/labels";
import type { TCostItem, TCostProblemCode } from "../types";

const PROBLEM_TITLES: Record<TCostProblemCode, string> = {
  NO_CREDENTIALS: "No AWS credentials",
  ACCESS_DENIED: "AWS refused the credentials",
  PRICE_LIST_FAILED: "No prices right now",
};

const none = <span className="text-muted-foreground">-</span>;

function ResourceCell({ item }: { item: TCostItem }) {
  const href = hrefOf(item);
  const name = <span className="inline-block max-w-56 whitespace-normal [overflow-wrap:anywhere]">{item.name}</span>;
  return (
    <div className="flex flex-col">
      {href ? (
        <Link href={href} className="font-bold text-link hover:text-link-hover hover:underline">
          {name}
        </Link>
      ) : (
        name
      )}
      <span className="text-sm text-muted-foreground">{typeLabel(item.type)}</span>
    </div>
  );
}

type TagCostPanelProps = { tagKey: string; tagValue: string | null };

/** What the tag's resources would cost a month on AWS: what they are from the emulator, prices from AWS's Price List API. */
export function TagCostPanel({ tagKey, tagValue }: TagCostPanelProps) {
  const { cost, lines, rates, free, unpriced } = useTagCostView(tagKey, tagValue);
  if (cost.isError) return <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the cost: {cost.error?.message}</p>;
  if (!cost.data) return <Skeleton className="h-96 w-full" />;
  const c = cost.data;
  if (c.items.length === 0) return <p className="py-6 text-center text-muted-foreground">No resource has this tag.</p>;

  return (
    <div className="flex flex-col gap-4">
      {c.problem ? (
        <ConsoleAlert type="warning" title={PROBLEM_TITLES[c.problem.code]}>
          <p>{c.problem.message}</p>
          {c.problem.code === "NO_CREDENTIALS" ? (
            <p className="mt-1">
              For example: <code className="font-mono text-[13px]">AWS_PROFILE=my-profile make be</code>. The resources are listed below without prices.
            </p>
          ) : null}
        </ConsoleAlert>
      ) : null}
      {c.unpriced > 0 ? (
        <ConsoleAlert type="info">
          {c.unpriced === 1 ? "1 charge has" : `${c.unpriced} charges have`} no price in AWS&apos;s price list, and {c.unpriced === 1 ? "isn't" : "aren't"} in the total.
        </ConsoleAlert>
      ) : null}

      <ConsoleContainer
        title="Estimated monthly cost"
        description={`On-demand prices in ${c.region}, ${c.hoursPerMonth} hours a month${c.source === "aws" ? ", from AWS's Price List API" : ""}.`}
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
            { header: "Resource", cell: (r) => (r.first ? <ResourceCell item={r.item} /> : null) },
            {
              header: "Charge",
              cell: (r) => (
                <div className="flex max-w-72 flex-col whitespace-normal">
                  <span>{r.line.label}</span>
                  {r.first && r.item.note ? <span className="text-sm text-muted-foreground">{r.item.note}</span> : null}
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
            { header: "Resource", cell: (r) => <ResourceCell item={r.item} /> },
            { header: "Charge", cell: (r) => r.rate.label },
            { header: "Price", numeric: true, cell: (r) => (r.rate.unitPrice === null ? none : perUnit(r.rate.unitPrice, r.rate.unit)) },
          ]}
        />
      </ConsoleContainer>

      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        {free.length ? <p>No charge of their own: {free.join(", ")}.</p> : null}
        {unpriced.map((i) => (
          <p key={i.arn}>
            Not priced: {i.name} ({typeLabel(i.type)}). {i.note}
          </p>
        ))}
        <p>
          An estimate. Free tier, savings plans, reserved instances, data transfer and taxes aren&apos;t counted. What each resource is comes from the emulator; prices come from AWS, with your
          credentials, and are kept for a day.
        </p>
      </div>
    </div>
  );
}
