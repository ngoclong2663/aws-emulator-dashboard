"use client";

import Link from "next/link";

import { ServiceIcon } from "@/components/console/ServiceIcon";
import { useHydrated } from "@/hooks/use-hydrated";
import { useNavigationSync } from "@/hooks/use-navigation-sync";
import { SERVICES } from "@/lib/services";
import { useNavigationStore } from "@/store/navigation-store";

/** The pinned services, under the top navigation. Pins live in the browser, so the server leaves the bar empty. It scrolls sideways when they don't fit: the fade shows that there is more. */
export function FavoritesBar() {
  const pinned = useNavigationStore((state) => state.pinned);
  const hydrated = useHydrated();
  useNavigationSync();
  return (
    <nav aria-label="Favorites" className="h-9 border-b border-topnav-border bg-topnav">
      {!hydrated ? null : pinned.length === 0 ? (
        <p className="flex h-full items-center px-4 text-xs text-topnav-text">Star a service in the Services menu to pin it here.</p>
      ) : (
        <ul className="no-scrollbar flex h-full items-center overflow-x-auto mask-r-from-[calc(100%-2.5rem)] mask-r-to-100% pr-10 pl-2">
          {pinned.map((id) => (
            <li key={id} className="shrink-0">
              <Link href={SERVICES[id].href} className="flex h-8 items-center gap-2 rounded-md px-2 text-xs font-semibold text-topnav-title hover:bg-accent">
                <ServiceIcon service={SERVICES[id]} size="sm" />
                {SERVICES[id].name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
