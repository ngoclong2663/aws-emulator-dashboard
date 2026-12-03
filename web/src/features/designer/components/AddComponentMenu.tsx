"use client";

import { ChevronDownIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { COMPONENT_KINDS, KIND_INFO, MAX_COMPONENTS, type TComponentKind } from "../model/design";

type AddComponentMenuProps = { count: number; onAdd: (kind: TComponentKind) => void; variant?: "primary" | "normal" };

/** "Add component": the services a design can hold. */
export function AddComponentMenu({ count, onAdd, variant = "normal" }: AddComponentMenuProps) {
  const full = count >= MAX_COMPONENTS;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<ConsoleButton variant={variant} disabled={full} title={full ? `At most ${MAX_COMPONENTS} components` : undefined} />}>
        Add component
        <ChevronDownIcon className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {COMPONENT_KINDS.map((kind) => (
          <DropdownMenuItem key={kind} onClick={() => onAdd(kind)} className="flex-col items-start gap-0 py-1.5">
            <span className="font-bold">{KIND_INFO[kind].label}</span>
            <span className="text-xs text-counter">{KIND_INFO[kind].hint}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
