import { useEffect, useState } from "react";

/**
 * The current time, updated every `intervalMs` (for countdowns). Starts at 0 and only ticks in the
 * browser: reading the clock during render breaks prerendering in Next.js 16.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
