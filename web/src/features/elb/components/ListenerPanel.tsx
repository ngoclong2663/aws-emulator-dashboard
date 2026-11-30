"use client";

import { useState } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { isEditable } from "../lib/status";
import type { TListener, TLoadBalancerDetails } from "../types";
import { RuleDialog } from "./RuleDialog";
import { RulesTable } from "./RulesTable";

type ListenerPanelProps = {
  lb: TLoadBalancerDetails;
  listener: TListener;
  /** Null: not known for this load balancer. */
  answers: boolean | null;
  onEdit: () => void;
  onDelete: () => void;
};

/** A listener with its rules. */
export function ListenerPanel({ lb, listener, answers, onEdit, onDelete }: ListenerPanelProps) {
  const [adding, setAdding] = useState(false);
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
          {lb.type === "application" ? (
            <ConsoleButton aria-label={`Add rule to listener ${listener.port}`} onClick={() => setAdding(true)}>
              Add rule
            </ConsoleButton>
          ) : null}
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
      <RulesTable lb={lb} listener={listener} />
      {adding ? <RuleDialog lb={lb} listener={listener} onClose={() => setAdding(false)} /> : null}
    </ConsoleContainer>
  );
}
