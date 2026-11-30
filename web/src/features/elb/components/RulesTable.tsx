"use client";

import { Fragment, useState } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { errorMessage } from "@/lib/form-errors";

import { deleteRuleApi, setOrderApi } from "../api/elb-api";
import { useElbMutation } from "../hooks/use-elb";
import { actionText, conditionText, share } from "../lib/rule-text";
import type { TAction, TListener, TLoadBalancerDetails, TRule } from "../types";
import { GroupLink } from "./parts";
import { RuleDialog } from "./RuleDialog";

function ActionView({ action }: { action: TAction }) {
  if (action.targetGroups.length === 0) return <span className="break-words">{actionText(action)}</span>;
  return (
    <span>
      Forward to{" "}
      {action.targetGroups.map((g, i) => (
        <Fragment key={g.arn}>
          {i > 0 ? ", " : null}
          <GroupLink arn={g.arn} />
          {share(g.weight, action.targetGroups) ? <span className="num"> {share(g.weight, action.targetGroups)}</span> : null}
        </Fragment>
      ))}
    </span>
  );
}

function ConditionsView({ rule }: { rule: TRule }) {
  if (rule.priority === null) return <span className="text-counter">No other rule matches</span>;
  // The emulator takes a rule without conditions (measured): it matches everything.
  if (rule.conditions.length === 0) return <span className="text-counter">Always: it has no conditions</span>;
  return (
    <ul className="flex flex-col gap-0.5 whitespace-normal">
      {rule.conditions.map((c, i) => (
        <li key={i}>
          {i > 0 ? <span className="text-counter">and </span> : null}
          <span className="break-words">{conditionText(c)}</span>
        </li>
      ))}
    </ul>
  );
}

type MoveButtonProps = { rule: TRule; by: -1 | 1; disabled: boolean; onMove: () => void };

function MoveButton({ rule, by, disabled, onMove }: MoveButtonProps) {
  const Icon = by < 0 ? ArrowUpIcon : ArrowDownIcon;
  return (
    <button
      type="button"
      aria-label={`Move rule ${rule.priority} ${by < 0 ? "up" : "down"}`}
      disabled={disabled}
      onClick={onMove}
      className="grid size-6 place-items-center rounded text-link hover:bg-raised hover:text-link-hover disabled:text-muted-foreground disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

/** A listener's rules, in the order they are tried. Only application load balancers have more than the default one. */
export function RulesTable({ lb, listener }: { lb: TLoadBalancerDetails; listener: TListener }) {
  const [editing, setEditing] = useState<TRule | null>(null);
  const [deleting, setDeleting] = useState<TRule | null>(null);
  const reorder = useElbMutation((order: string[]) => setOrderApi(listener.arn, order));
  const del = useElbMutation(deleteRuleApi);
  const own = listener.rules.filter((r) => r.priority !== null);
  const managed = lb.type === "application";

  const move = async (index: number, by: -1 | 1) => {
    const order = own.map((r) => r.arn);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    try {
      await reorder.mutateAsync(order);
    } catch (err) {
      toast.error(errorMessage(err, "The order could not be changed"));
    }
  };

  return (
    <>
      <SimpleTable<TRule>
        rows={listener.rules}
        keyOf={(r) => r.arn}
        empty="No rules."
        columns={[
          { header: "Priority", cell: (r) => <span className="num">{r.priority ?? "Default"}</span> },
          { header: "If", cell: (r) => <ConditionsView rule={r} /> },
          {
            header: "Then",
            cell: (r) => (
              <ul className="flex flex-col gap-0.5 whitespace-normal">
                {r.actions.map((a, i) => (
                  <li key={i}>
                    <ActionView action={a} />
                  </li>
                ))}
                {r.transforms.length ? <li className="text-counter">after {r.transforms.map((t) => t.replaceAll("-", " ")).join(" and ")}</li> : null}
              </ul>
            ),
          },
          {
            header: "Actions",
            cell: (r) => {
              if (!managed || r.priority === null) return null;
              const index = own.indexOf(r);
              return (
                <span className="flex items-center justify-end gap-3">
                  <span className="flex">
                    <MoveButton rule={r} by={-1} disabled={reorder.isPending || index === 0} onMove={() => void move(index, -1)} />
                    <MoveButton rule={r} by={1} disabled={reorder.isPending || index === own.length - 1} onMove={() => void move(index, 1)} />
                  </span>
                  {r.editable ? (
                    <RowAction label={`Edit rule ${r.priority}`} onClick={() => setEditing(r)}>
                      Edit
                    </RowAction>
                  ) : null}
                  <RowAction label={`Delete rule ${r.priority}`} onClick={() => setDeleting(r)}>
                    Delete
                  </RowAction>
                </span>
              );
            },
          },
        ]}
      />
      {editing ? <RuleDialog lb={lb} listener={listener} rule={editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDeleteDialog
        key={deleting?.arn}
        open={deleting !== null}
        title="Delete rule"
        description={
          <>
            Deletes rule {deleting?.priority} ({deleting?.conditions.map(conditionText).join(" and ") || "no conditions"}). There is no undo.
          </>
        }
        confirmText={String(deleting?.priority ?? "")}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.arn);
            toast.success(`Deleted rule ${deleting.priority}`);
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err, "The rule could not be deleted"));
          }
        }}
      />
    </>
  );
}
