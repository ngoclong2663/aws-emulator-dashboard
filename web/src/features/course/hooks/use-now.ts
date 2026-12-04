import { useSyncExternalStore } from "react";

/**
 * The time now, to the step (in ms), updated every step. 0 while the server renders and during
 * hydration, so the page's HTML doesn't depend on when it was made.
 */
export function useNow(step: number): number {
  return useSyncExternalStore(
    (onChange) => {
      const timer = setInterval(onChange, step);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / step) * step,
    () => 0,
  );
}
