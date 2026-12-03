"use client";

import { useMemo } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { useDesignerStore } from "@/store/designer-store";

import { checkDesign } from "../model/checks";
import type { TComponentKind, TDesign } from "../model/design";
import { AddComponentMenu } from "./AddComponentMenu";
import { ComponentCard } from "./ComponentCard";
import { DesignSettings } from "./DesignSettings";

/** After adding a component, bring its card into view and put the cursor in its name. */
function reveal(id: string) {
  requestAnimationFrame(() => {
    document.getElementById(`component-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    document.getElementById(`${id}-name`)?.focus({ preventScroll: true });
  });
}

type DesignPanelProps = { design: TDesign; onRenamed: (name: string) => void };

/** The Design tab: settings, then each component with its options and connections. */
export function DesignPanel({ design, onRenamed }: DesignPanelProps) {
  const addComponent = useDesignerStore((s) => s.addComponent);
  const problems = useMemo(() => checkDesign(design), [design]);
  const errors = problems.filter((p) => p.level === "error").length;
  const add = (kind: TComponentKind) => reveal(addComponent(design.name, kind));

  return (
    <div className="flex flex-col gap-4">
      {problems
        .filter((p) => p.component === null)
        .map((p) => (
          <ConsoleAlert key={p.message} type={p.level}>
            {p.message}
          </ConsoleAlert>
        ))}
      {errors > 0 ? <ConsoleAlert type="error" title={errors === 1 ? "1 problem to fix" : `${errors} problems to fix`}>Each is shown on its component below.</ConsoleAlert> : null}
      <DesignSettings key={design.name} design={design} onRenamed={onRenamed} />
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h2 className="text-xl leading-7 font-bold">
            Components <span className="font-normal text-counter">({design.components.length})</span>
          </h2>
          <p className="text-sm text-muted-foreground">The VPC, subnets, security groups, IAM roles and target groups follow from these and their connections.</p>
        </div>
        <AddComponentMenu count={design.components.length} onAdd={add} variant="primary" />
      </div>
      {design.components.length === 0 ? (
        <div className="rounded-container border border-dashed border-border py-10 text-center">
          <p className="font-bold">No components</p>
          <p className="text-muted-foreground">Add a service, such as a load balancer and an instance, then connect them.</p>
        </div>
      ) : (
        design.components.map((c) => <ComponentCard key={c.id} design={design} component={c} problems={problems.filter((p) => p.component === c.id)} />)
      )}
    </div>
  );
}
