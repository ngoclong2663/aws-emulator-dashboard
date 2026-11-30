import { Fragment } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { actionText, conditionText, share } from "../lib/rule-text";
import { isEditable } from "../lib/status";
import type { TAction, TListener, TRule } from "../types";
import { GroupLink } from "./parts";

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

type ListenerPanelProps = {
  listener: TListener;
  /** Null: not known for this load balancer. */
  answers: boolean | null;
  onEdit: () => void;
  onDelete: () => void;
};

/** A listener with its rules, in the order they are tried. */
export function ListenerPanel({ listener, answers, onEdit, onDelete }: ListenerPanelProps) {
  const tls = [listener.sslPolicy ? `Policy ${listener.sslPolicy}` : null, listener.certificateArns.length ? `Certificate ${listener.certificateArns.join(", ")}` : null].filter(Boolean);
  return (
    <ConsoleContainer
      title={`Listener ${listener.protocol}:${listener.port}`}
      description={tls.length ? tls.join(" · ") : undefined}
      actions={
        <>
          {answers === null ? null : answers ? (
            <StatusIndicator type="success" className="mr-2">
              Answers requests
            </StatusIndicator>
          ) : (
            <StatusIndicator type="stopped" className="mr-2">
              Can&apos;t be reached in the emulator
            </StatusIndicator>
          )}
          {isEditable(listener) ? (
            <ConsoleButton aria-label={`Edit listener ${listener.port}`} onClick={onEdit}>
              Edit
            </ConsoleButton>
          ) : null}
          <ConsoleButton aria-label={`Delete listener ${listener.port}`} onClick={onDelete}>
            Delete
          </ConsoleButton>
        </>
      }
    >
      <SimpleTable<TRule>
        rows={listener.rules}
        keyOf={(r) => r.arn}
        empty="No rules."
        columns={[
          { header: "Priority", cell: (r) => <span className="num">{r.priority ?? "Default"}</span> },
          {
            header: "If",
            cell: (r) =>
              r.conditions.length ? (
                <ul className="flex flex-col gap-0.5 whitespace-normal">
                  {r.conditions.map((c, i) => (
                    <li key={i}>
                      {i > 0 ? <span className="text-counter">and </span> : null}
                      <span className="break-words">{conditionText(c)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-counter">No other rule matches</span>
              ),
          },
          {
            header: "Then",
            cell: (r) => (
              <ul className="flex flex-col gap-0.5 whitespace-normal">
                {r.actions.map((a, i) => (
                  <li key={i}>
                    <ActionView action={a} />
                  </li>
                ))}
              </ul>
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}
