"use client";

import { Fragment, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * Remounts its children when the user leaves the page. With `cacheComponents`, Next.js hides the
 * previous page instead of unmounting it, so its state (and any secret value on screen) would still
 * be there on return. Hiding runs effect cleanups, which is where the reset happens.
 */
export function ResetOnLeave({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
