"use client";

import Link from "next/link";

import { PlainFrame } from "@/components/app-shell/AppShell";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { PinButton } from "@/components/console/PinButton";
import { ServiceIcon } from "@/components/console/ServiceIcon";
import { SERVICES_BY_CATEGORY } from "@/lib/services";

/** Every service by category, with the star that pins it. */
export function ServicesScreen() {
  return (
    <PlainFrame>
      <div>
        <h1 className="text-2xl leading-8 font-bold">All services</h1>
        <p className="text-muted-foreground">Star a service to pin it to the favorites bar.</p>
      </div>
      <ConsoleContainer>
        <div className="flex flex-col gap-6">
          {SERVICES_BY_CATEGORY.map(({ category, services }) => (
            <section key={category}>
              <h2 className="border-b border-rule pb-2 text-base font-bold">{category}</h2>
              <ul className="grid gap-x-10 sm:grid-cols-2 xl:grid-cols-3">
                {services.map((service) => (
                  <li key={service.id} className="flex items-center gap-3 pt-3">
                    <ServiceIcon service={service} size="lg" />
                    <div className="min-w-0 flex-1">
                      <Link href={service.href} className="font-semibold text-link hover:text-link-hover hover:underline">
                        {service.name}
                      </Link>
                      <p className="text-pretty text-muted-foreground">{service.description}</p>
                    </div>
                    <PinButton service={service} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </ConsoleContainer>
    </PlainFrame>
  );
}
