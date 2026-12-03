"use client";

import Link from "next/link";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { pluralize } from "@/lib/format";

import { type TResourcesView, useResourcesByTag } from "../hooks/use-resources-by-tag";
import { hrefOf, serviceLabel, typeLabel } from "../lib/labels";
import type { TTaggedResource } from "../types";
import { TagCostPanel } from "./TagCostPanel";
import { TagDiagramPanel } from "./TagDiagramPanel";

const ROOT = { label: "Resources by tag", href: "/resources" };
const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

function NameCell({ resource }: { resource: TTaggedResource }) {
  const href = hrefOf(resource);
  return href ? (
    <Link href={href} className={`${linkClass} inline-block max-w-64 min-w-44 whitespace-normal [overflow-wrap:anywhere]`}>
      {resource.name}
    </Link>
  ) : (
    <span className="inline-block max-w-64 min-w-44 whitespace-normal [overflow-wrap:anywhere]">{resource.name}</span>
  );
}

/** The resource's other tags, as "key = value". */
function OtherTags({ tags, chosen }: { tags: Record<string, string>; chosen: string }) {
  const others = Object.entries(tags).filter(([k]) => k !== chosen && k !== "Name");
  if (others.length === 0) return <span className="text-muted-foreground">-</span>;
  return (
    <span className="flex max-w-80 flex-wrap gap-1 whitespace-normal">
      {others.map(([k, v]) => (
        <span key={k} className="rounded-[3px] bg-muted px-1.5 py-0.5 text-xs whitespace-nowrap">
          {k} = {v || "(empty)"}
        </span>
      ))}
    </span>
  );
}

type ResourcesByTagScreenProps = { tagKey: string | null; tagValue: string | null; view: TResourcesView };

/** Pick a tag, see every resource with it, across services. The tag is in the URL. */
export function ResourcesByTagScreen({ tagKey, tagValue, view }: ResourcesByTagScreenProps) {
  const s = useResourcesByTag(tagKey, tagValue, view);
  return (
    <ListPage
      root={ROOT}
      title="Resources by tag"
      count={s.resources.data ? s.rows.length : undefined}
      description="Every resource in the emulator with the tag you choose. Terraform's default_tags put one on everything a stack makes."
      notice={null}
      query={s.tags}
      actions={
        s.key && s.value !== null ? (
          <ConsoleButton onClick={s.openAsDesign} title="The resources with this tag, read back as a design to change, price and turn into Terraform">
            Open as a design
          </ConsoleButton>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {s.keys.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No resource has a tag yet. Apply a stack with tags, for example make tf-apply.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:max-w-3xl">
              <label className="flex flex-col gap-1 text-sm font-bold">
                Tag key
                <ConsoleSelect label="Tag key" value={s.key} options={s.keyOptions} onChange={s.chooseKey} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-bold">
                Tag value
                <ConsoleSelect label="Tag value" value={s.valueOption} options={s.valueOptions} onChange={s.chooseValue} />
              </label>
            </div>
            <Tabs value={s.view} onValueChange={(v) => s.chooseView(v as TResourcesView)} className="gap-4">
              <TabsList variant="line">
                <TabsTrigger value="table" className="px-3">
                  Resources
                </TabsTrigger>
                <TabsTrigger value="diagram" className="px-3">
                  Diagram
                </TabsTrigger>
                <TabsTrigger value="cost" className="px-3">
                  Cost
                </TabsTrigger>
              </TabsList>
              <TabsContent value="table" className="flex flex-col gap-4">
                {s.resources.isError ? (
                  <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the resources: {s.resources.error?.message}</p>
                ) : !s.resources.data ? (
                  <Skeleton className="h-24 w-full" />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <TextFilter className="min-w-64 flex-1" value={s.filter} onChange={s.setFilter} placeholder="Find resources by name, type or ID" countText={pluralize(s.rows.length, "match", "matches")} />
                      <ConsoleSelect className="w-52" label="Service" value={s.service} options={s.serviceOptions} onChange={s.setService} />
                    </div>
                    <SimpleTable<TTaggedResource>
                      rows={s.rows}
                      keyOf={(r) => r.arn}
                      empty={s.all.length ? "No resource matches." : "No resource has this tag."}
                      columns={[
                        { header: "Name", cell: (r) => <NameCell resource={r} /> },
                        { header: "Service", cell: (r) => serviceLabel(r) },
                        { header: "Type", cell: (r) => typeLabel(r.type) },
                        { header: "ID", cell: (r) => <span className="inline-block max-w-72 min-w-48 font-mono text-[13px] whitespace-normal [overflow-wrap:anywhere]">{r.id}</span> },
                        {
                          header: "VPC",
                          cell: (r) =>
                            r.vpcId ? (
                              <Link href={`/vpc/${encodeURIComponent(r.vpcId)}`} className={`${linkClass} font-mono text-[13px] font-normal`}>
                                {r.vpcId}
                              </Link>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            ),
                        },
                        { header: "Other tags", cell: (r) => <OtherTags tags={r.tags} chosen={s.key} /> },
                      ]}
                    />
                  </>
                )}
              </TabsContent>
              <TabsContent value="diagram">{s.key ? <TagDiagramPanel tagKey={s.key} tagValue={s.value} /> : null}</TabsContent>
              <TabsContent value="cost">{s.key ? <TagCostPanel tagKey={s.key} tagValue={s.value} /> : null}</TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </ListPage>
  );
}

