"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ServiceIcon } from "@/components/console/ServiceIcon";
import { useHydrated } from "@/hooks/use-hydrated";
import { SERVICES } from "@/lib/services";
import { useNavigationStore } from "@/store/navigation-store";

/** Services by last visit, down then across, as on AWS. They live in the browser, so the server shows none. */
export function RecentWidget({ className }: { className?: string }) {
  const router = useRouter();
  const recent = useNavigationStore((state) => state.recent);
  const hydrated = useHydrated();
  return (
    <ConsoleContainer title="Recently visited" className={className} actions={<ConsoleButton onClick={() => router.push("/services")}>All services</ConsoleButton>}>
      {!hydrated ? null : recent.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-10 text-center">
          <p className="font-bold">No recently visited services</p>
          <p className="text-muted-foreground">The services you open are listed here.</p>
        </div>
      ) : (
        <ul className="gap-x-10 sm:columns-2">
          {recent.map((id) => (
            <li key={id} className="break-inside-avoid border-b border-rule">
              <Link href={SERVICES[id].href} className="group flex h-11 items-center gap-3 font-semibold text-foreground">
                <ServiceIcon service={SERVICES[id]} />
                <span className="underline decoration-link-line underline-offset-4 group-hover:decoration-current">{SERVICES[id].name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ConsoleContainer>
  );
}
