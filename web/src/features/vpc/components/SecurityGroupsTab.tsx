"use client";

import { useState } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";

import { deleteGroupApi, deleteRuleApi } from "../api/vpc-api";
import { ruleText } from "../rule-text";
import type { TSecurityGroup, TTopology } from "../types";
import { AddRuleDialog } from "./AddRuleDialog";
import { CreateGroupDialog } from "./CreateDialogs";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { useConfirmDelete } from "./parts";

export function SecurityGroupsTab({ topology }: { topology: TTopology }) {
  const groups = topology.securityGroups;
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<TSecurityGroup | null>(null);
  const del = useConfirmDelete();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <ConsoleButton onClick={() => setCreating(true)}>Create security group</ConsoleButton>
      </div>
      {groups.map((g) => (
        <ConsoleContainer
          key={g.id}
          title={g.name}
          description={
            <>
              <span className="font-mono text-[13px]">{g.id}</span>. {g.description}
            </>
          }
          actions={
            <>
              <ConsoleButton aria-label={`Add rule to ${g.name}`} onClick={() => setAdding(g)}>
                Add rule
              </ConsoleButton>
              <ConsoleButton
                disabled={g.isDefault}
                aria-label={`Delete security group ${g.name}`}
                onClick={() => del.ask({ title: "Delete security group", what: `security group ${g.name}`, confirm: g.name, run: () => deleteGroupApi(g.id) })}
              >
                Delete
              </ConsoleButton>
            </>
          }
        >
          <SimpleTable
            rows={[...g.rules].sort((a, b) => (a.direction < b.direction ? -1 : a.direction > b.direction ? 1 : 0))}
            keyOf={(r) => r.id}
            empty="No rules: nothing is allowed in or out."
            columns={[
              { header: "Direction", cell: (r) => (r.direction === "inbound" ? "Inbound" : "Outbound") },
              { header: "Allows", cell: (r) => <span className="font-bold">{ruleText(r, g.id, groups)}</span> },
              { header: "Description", cell: (r) => r.description ?? "-" },
              { header: "Rule ID", cell: (r) => <span className="font-mono text-[13px] text-interactive">{r.id}</span> },
              {
                header: "Actions",
                cell: (r) => (
                  <span className="flex justify-end">
                    <RowAction
                      label={`Delete rule ${ruleText(r, g.id, groups)} of ${g.name}`}
                      onClick={() => del.ask({ title: "Delete rule", what: `rule ${ruleText(r, g.id, groups)}`, confirm: "delete", run: () => deleteRuleApi(g.id, r.id, r.direction) })}
                    >
                      Delete
                    </RowAction>
                  </span>
                ),
              },
            ]}
          />
        </ConsoleContainer>
      ))}
      {creating ? <CreateGroupDialog vpcId={topology.vpc.id} onClose={() => setCreating(false)} /> : null}
      {adding ? <AddRuleDialog group={adding} groups={groups} onClose={() => setAdding(null)} /> : null}
      {del.dialog}
    </div>
  );
}
