"use client";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import type { TTagDesign } from "@/features/tags/types";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useDesignFromTag } from "../hooks/use-design-from-tag";
import { useFromTagForm } from "../hooks/use-from-tag-form";
import { DESIGNS_HREF, taggedHref } from "../lib/links";
import { settingsOf } from "../lib/fields";
import { KIND_INFO, type TComponent } from "../model/design";
import type { TLeftOut } from "../model/from-tag";

const wrap = "inline-block max-w-72 min-w-36 whitespace-normal [overflow-wrap:anywhere]";

type TReviewProps = { stack: TTagDesign; tag: string; backHref: string; defaultName: string };

/** What the stack becomes: the name to save it under, its components, and what was left out or changed. */
function FromTagReview({ stack, tag, backHref, defaultName }: TReviewProps) {
  const { form, handleSubmit, cancel, errors, result, problems } = useFromTagForm(stack, defaultName, backHref);
  const { design, leftOut, notes, folded } = result;
  const nameOf = (id: string) => design.components.find((c) => c.id === id)?.name ?? id;
  const errorCount = problems.filter((p) => p.level === "error").length;
  return (
    <>
      <ConsoleContainer title="Design" description={`${design.region}. Saved in this browser, like any design: change it, price it and download its Terraform.`}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <Field data-invalid={Boolean(errors.name)} className="max-w-md">
            <FieldLabel htmlFor="from-tag-name">Name</FieldLabel>
            <Input id="from-tag-name" autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.name)} {...form.register("name")} />
            <FieldDescription>Becomes the Project tag of what its Terraform makes. Components keep the names of the resources.</FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>
          <p className="max-w-[70ch] text-pretty">
            {pluralize(stack.nodes.length, "resource")} tagged {tag}: {pluralize(design.components.length, "component")} and {pluralize(design.connections.length, "connection")}.{" "}
            {folded ? `${pluralize(folded, "resource")} the design's Terraform makes around them (VPC, subnets, security groups, roles, target groups, rules) ${folded === 1 ? "is" : "are"} folded in. ` : ""}
            {leftOut.length ? `${pluralize(leftOut.length, "resource")} ${leftOut.length === 1 ? "is" : "are"} left out.` : "Nothing is left out."}
          </p>
          <div className="flex flex-wrap gap-2">
            <ConsoleButton type="submit" variant="primary" disabled={design.components.length === 0}>
              Create design
            </ConsoleButton>
            <ConsoleButton type="button" variant="link" onClick={cancel}>
              Cancel
            </ConsoleButton>
          </div>
        </form>
      </ConsoleContainer>
      {notes.length ? (
        <ConsoleAlert type="warning" title="What changed on the way">
          <ul className="list-disc pl-5 text-pretty">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </ConsoleAlert>
      ) : null}
      {errorCount ? (
        <ConsoleAlert type="error" title={`${pluralize(errorCount, "problem")} to fix after creating it`}>
          <ul className="list-disc pl-5 text-pretty">
            {problems
              .filter((p) => p.level === "error")
              .map((p) => (
                <li key={p.message}>{p.message}</li>
              ))}
          </ul>
        </ConsoleAlert>
      ) : null}
      <ConsoleContainer title="Components" counter={`(${design.components.length})`} description="Each resource the designer knows, with the options read from it.">
        <SimpleTable<TComponent>
          rows={design.components}
          keyOf={(c) => c.id}
          empty="No resource of this tag can be a component."
          columns={[
            { header: "Name", cell: (c) => <span className={`${wrap} font-bold`}>{c.name}</span> },
            { header: "Kind", cell: (c) => KIND_INFO[c.kind].label },
            { header: "Settings", cell: (c) => <span className={wrap}>{settingsOf(c, nameOf)}</span> },
            {
              header: "Connects to",
              cell: (c) => {
                const to = design.connections.filter((k) => k.from === c.id).map((k) => nameOf(k.to));
                return to.length ? <span className={wrap}>{to.join(", ")}</span> : <span className="text-muted-foreground">-</span>;
              },
            },
          ]}
        />
      </ConsoleContainer>
      {leftOut.length ? (
        <ConsoleContainer title="Left out" counter={`(${leftOut.length})`} description="Resources with the tag that a design can't hold. They stay as they are.">
          <SimpleTable<TLeftOut>
            rows={leftOut}
            keyOf={(r) => `${r.what}|${r.name}`}
            empty="Nothing."
            columns={[
              { header: "Name", cell: (r) => <span className={wrap}>{r.name}</span> },
              { header: "Resource", cell: (r) => r.what },
              { header: "Why", cell: (r) => <span className="inline-block max-w-96 min-w-48 whitespace-normal">{r.why}</span> },
            ]}
          />
        </ConsoleContainer>
      ) : null}
    </>
  );
}

type DesignFromTagScreenProps = { tagKey: string; tagValue: string | null };

/** "Open as a design": the resources with a tag, read back as a design to save. */
export function DesignFromTagScreen({ tagKey, tagValue }: DesignFromTagScreenProps) {
  const { loaded, stack, defaultName } = useDesignFromTag(tagKey, tagValue);
  const tag = `${tagKey} = ${tagValue || "(empty)"}`;
  const backHref = taggedHref(tagKey, tagValue ?? "");
  const err = stack.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture designer", href: DESIGNS_HREF }, { label: "Designs", href: DESIGNS_HREF }, { label: "Open as a design" }]} />
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl leading-8 font-bold">Open as a design</h1>
        <p className="max-w-[70ch] text-pretty text-muted-foreground">The resources tagged {tagKey ? tag : "with a tag"}, read back as a design: what they are, how they connect, and what a design can&apos;t hold.</p>
      </div>
      {!tagKey || tagValue === null ? (
        <ConsoleAlert type="error" title="Choose a tag and a value">
          Open this page from Resources by tag, with a tag key and one of its values.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => stack.refetch()} isRetrying={stack.isFetching} />
      ) : stack.isError ? (
        <ConsoleAlert type="error" title="Couldn't read the resources">
          {err?.message}
        </ConsoleAlert>
      ) : !stack.data || !loaded ? (
        <Skeleton className="h-64 w-full rounded-container" />
      ) : stack.data.nodes.length === 0 ? (
        <ConsoleAlert type="info" title={`No resource is tagged ${tag}`}>
          Apply a stack with this tag first, or pick another tag on Resources by tag.
        </ConsoleAlert>
      ) : (
        <FromTagReview stack={stack.data} tag={tag} backHref={backHref} defaultName={defaultName} />
      )}
    </PageContent>
  );
}
