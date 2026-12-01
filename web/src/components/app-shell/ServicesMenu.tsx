"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDownIcon, ArrowUpIcon, LayoutGridIcon } from "lucide-react";

import { PinButton } from "@/components/console/PinButton";
import { ServiceIcon } from "@/components/console/ServiceIcon";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SERVICES, SERVICES_BY_CATEGORY, type TService } from "@/lib/services";
import { useNavigationStore } from "@/store/navigation-store";

type ServiceRowProps = { service: TService; onOpen: () => void; move?: { first: boolean; last: boolean } };

function ServiceRow({ service, onOpen, move }: ServiceRowProps) {
  const movePin = useNavigationStore((state) => state.movePin);
  const arrow = "grid size-7 shrink-0 place-items-center rounded-md text-interactive hover:text-link disabled:text-border";
  return (
    <li className="flex items-center rounded-md pr-1 hover:bg-accent">
      <Link href={service.href} onClick={onOpen} className="flex h-9 min-w-0 flex-1 items-center gap-2.5 px-2">
        <ServiceIcon service={service} />
        <span className="truncate">{service.name}</span>
      </Link>
      {move ? (
        <>
          <button type="button" className={arrow} disabled={move.first} aria-label={`Move ${service.name} left in the favorites bar`} onClick={() => movePin(service.id, -1)}>
            <ArrowUpIcon className="size-4" aria-hidden="true" />
          </button>
          <button type="button" className={arrow} disabled={move.last} aria-label={`Move ${service.name} right in the favorites bar`} onClick={() => movePin(service.id, 1)}>
            <ArrowDownIcon className="size-4" aria-hidden="true" />
          </button>
        </>
      ) : null}
      <PinButton service={service} />
    </li>
  );
}

/** The grid button of the top navigation: every service by category, and the order of the favorites. */
export function ServicesMenu() {
  const [open, setOpen] = useState(false);
  const pinned = useNavigationStore((state) => state.pinned);
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={<button type="button" aria-label="Services" title="Services" className="grid size-8 shrink-0 place-items-center rounded-md text-topnav-text hover:bg-accent hover:text-topnav-title" />}
      >
        <LayoutGridIcon className="size-4" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="left" className="w-full gap-0 sm:max-w-96">
        <SheetHeader className="border-b border-rule">
          <SheetTitle className="text-lg font-bold">Services</SheetTitle>
          <SheetDescription>Star a service to pin it to the favorites bar.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4">
          {pinned.length > 0 ? (
            <section>
              <h3 className="mb-1 px-2 font-bold text-foreground">Favorites</h3>
              <ul>
                {pinned.map((id, i) => (
                  <ServiceRow key={id} service={SERVICES[id]} onOpen={close} move={{ first: i === 0, last: i === pinned.length - 1 }} />
                ))}
              </ul>
            </section>
          ) : null}
          {SERVICES_BY_CATEGORY.map(({ category, services }) => (
            <section key={category}>
              <h3 className="mb-1 px-2 font-bold text-foreground">{category}</h3>
              <ul>
                {services.map((service) => (
                  <ServiceRow key={service.id} service={service} onOpen={close} />
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="border-t border-rule px-5 py-3">
          <Link href="/services" onClick={close} className="font-bold text-link hover:underline">
            View all services
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
