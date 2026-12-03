"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { useDesignerStore } from "@/store/designer-store";

import { useComponentForm } from "../hooks/use-component-form";
import { placementOf } from "../lib/fields";
import type { TProblem } from "../model/checks";
import { KIND_INFO, type TComponent, type TDesign } from "../model/design";
import { ComponentConnections } from "./ComponentConnections";
import { ComponentFields } from "./ComponentFields";

type ComponentCardProps = { design: TDesign; component: TComponent; problems: TProblem[] };

/** One component: its options, its connections, and what is wrong with it. */
export function ComponentCard({ design, component, problems }: ComponentCardProps) {
  const removeComponent = useDesignerStore((s) => s.removeComponent);
  const { form } = useComponentForm(design.name, component);
  return (
    <section id={`component-${component.id}`} aria-label={component.name} className="scroll-mt-24">
      <ConsoleContainer
        title={<span className="[overflow-wrap:anywhere]">{component.name}</span>}
        description={`${KIND_INFO[component.kind].label}. ${placementOf(component)}.`}
        actions={
          <ConsoleButton variant="link" onClick={() => removeComponent(design.name, component.id)}>
            Remove
          </ConsoleButton>
        }
      >
        <div className="flex flex-col gap-4">
          {problems.map((p) => (
            <ConsoleAlert key={p.message} type={p.level}>
              {p.message}
            </ConsoleAlert>
          ))}
          <ComponentFields design={design} component={component} form={form} />
          <ComponentConnections design={design} component={component} />
        </div>
      </ConsoleContainer>
    </section>
  );
}
