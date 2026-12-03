"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { useDesignerStore } from "@/store/designer-store";

import { COMPONENT_KINDS, connectionRule, networkPort, KIND_INFO, type TComponent, type TDesign } from "../model/design";

type ComponentConnectionsProps = { design: TDesign; component: TComponent };

/** What the component connects to (each a checkbox), and what reaches it. */
export function ComponentConnections({ design, component }: ComponentConnectionsProps) {
  const setConnection = useDesignerStore((s) => s.setConnection);
  const reachable = COMPONENT_KINDS.filter((k) => connectionRule(component.kind, k));
  const candidates = design.components.filter((t) => t.id !== component.id && connectionRule(component.kind, t.kind));
  const isOn = (to: string) => design.connections.some((k) => k.from === component.id && k.to === to);
  const incoming = design.connections.flatMap((k) => {
    const from = design.components.find((c) => c.id === k.from);
    if (k.to !== component.id || !from) return [];
    // "forwards", "sends"… or, for a security group rule, the port.
    const label = connectionRule(from.kind, component.kind)?.label || `TCP ${networkPort(component) ?? ""}`;
    return [`${from.name} (${label})`];
  });
  const id = (to: string) => `${component.id}-to-${to}`;

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      {reachable.length ? (
        <>
          <p className="text-sm font-bold">Connects to</p>
          {candidates.length ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {candidates.map((t) => (
                <li key={t.id} className="flex items-start gap-2">
                  <Checkbox id={id(t.id)} className="mt-0.5" checked={isOn(t.id)} onCheckedChange={(on) => setConnection(design.name, component.id, t.id, on === true)} />
                  <label htmlFor={id(t.id)} className="flex min-w-0 cursor-pointer flex-col">
                    <span className="[overflow-wrap:anywhere]">{t.name}</span>
                    <span className="text-xs text-counter">{connectionRule(component.kind, t.kind)?.makes}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing yet. It can connect to: {reachable.map((k) => KIND_INFO[k].label).join(", ")}.</p>
          )}
        </>
      ) : null}
      <p className="text-sm text-muted-foreground">
        <span className="font-bold text-foreground">Reached from:</span> {incoming.length ? incoming.join(", ") : "nothing"}
      </p>
    </div>
  );
}
