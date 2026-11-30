import type { TStatus } from "@/components/console/StatusIndicator";

import type { TInstanceAction } from "./types";

const CHANGING = ["pending", "stopping", "shutting-down"];
export const isChanging = (state: string) => CHANGING.includes(state);

export function stateStatus(state: string): TStatus {
  if (state === "running") return "success";
  return isChanging(state) ? "pending" : "stopped";
}

/** "shutting-down" → "Shutting down". */
export const stateText = (state: string) => (state ? state[0].toUpperCase() + state.slice(1).replace("-", " ") : "-");

const ALLOWED: Record<TInstanceAction, string[]> = {
  start: ["stopped"],
  stop: ["running", "pending"],
  reboot: ["running"],
  terminate: ["pending", "running", "stopping", "stopped"],
};
/** EC2 applies an action to all or none, so every selected instance must allow it. */
export const allows = (action: TInstanceAction, states: string[]) => states.length > 0 && states.every((s) => ALLOWED[action].includes(s));
