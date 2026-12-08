"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useGroups } from "../hooks/use-autoscaling";
import { groupHref } from "../lib/autoscaling";
import type { TGroup } from "../types";
import { GroupDialog } from "./GroupDialog";
import { AutoScalingNotice, GroupLink, linkClass, none, ROOT, stamp } from "./parts";

function InstancesCell({ g }: { g: TGroup }) {
  const inService = g.instances.filter((i) => i.lifecycle === "InService").length;
  const busy = g.instances.length !== inService || inService !== g.desired;
  return (
    <StatusIndicator type={g.status ? "stopped" : busy ? "pending" : "success"}>
      {g.status ?? `${inService} of ${g.desired} in service`}
    </StatusIndicator>
  );
}

export function GroupsScreen() {
  const router = useRouter();
  const query = useGroups();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.groups ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((g) => !needle || [g.name, g.template?.name ?? ""].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Auto Scaling groups"
      count={query.data ? rows.length : undefined}
      description="A group keeps a number of instances running from a launch template, between a minimum and a maximum, and replaces the unhealthy ones."
      notice={<AutoScalingNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create Auto Scaling group
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find groups by name or launch template" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TGroup>
          rows={rows}
          keyOf={(g) => g.arn || g.name}
          empty={all.length ? "No group matches." : "No Auto Scaling groups."}
          columns={[
            { header: "Name", cell: (g) => <GroupLink name={g.name} /> },
            { header: "Instances", cell: (g) => <InstancesCell g={g} /> },
            { header: "Min", numeric: true, cell: (g) => g.min },
            { header: "Desired", numeric: true, cell: (g) => g.desired },
            { header: "Max", numeric: true, cell: (g) => g.max },
            {
              header: "Launch template",
              cell: (g) =>
                g.template ? (
                  <span className="break-all">
                    <Link href={`/ec2/launch-templates/${g.template.id}`} className={linkClass}>
                      {g.template.name || g.template.id}
                    </Link>{" "}
                    <span className="text-counter">{g.template.version}</span>
                  </span>
                ) : (
                  none
                ),
            },
            { header: "Zones", cell: (g) => g.zones.join(", ") || none },
            { header: "Health check", cell: (g) => g.healthCheckType },
            { header: "Created", cell: (g) => stamp(g.createdAt) },
          ]}
        />
      </div>
      {creating ? <GroupDialog group={null} onClose={() => setCreating(false)} onSaved={(name) => router.push(groupHref(name))} /> : null}
    </ListPage>
  );
}
