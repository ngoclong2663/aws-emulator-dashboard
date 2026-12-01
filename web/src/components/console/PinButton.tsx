"use client";

import { StarIcon } from "lucide-react";

import type { TService } from "@/lib/services";
import { cn } from "@/lib/utils";
import { useNavigationStore } from "@/store/navigation-store";

/** The star that puts a service in the favorites bar, or takes it out. */
export function PinButton({ service, className }: { service: TService; className?: string }) {
  const pinned = useNavigationStore((state) => state.pinned.includes(service.id));
  const togglePin = useNavigationStore((state) => state.togglePin);
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={`Pin ${service.name} to the favorites bar`}
      title={pinned ? "Remove from favorites" : "Add to favorites"}
      onClick={() => togglePin(service.id)}
      className={cn("grid size-7 shrink-0 place-items-center rounded-md text-interactive hover:text-link", className)}
    >
      <StarIcon className={cn("size-4", pinned && "fill-service-star text-service-star")} aria-hidden="true" />
    </button>
  );
}
