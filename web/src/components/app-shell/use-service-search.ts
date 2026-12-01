import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { SERVICE_LIST, type TService } from "@/lib/services";

export type TSearchEntry = { key: string; label: string; detail: string; href: string; service: TService; isService: boolean; text: string };
export type TSearchGroup = { value: string; items: TSearchEntry[] };

const services: TSearchEntry[] = SERVICE_LIST.map((service) => ({
  key: service.id,
  label: service.name,
  detail: service.description,
  href: service.href,
  service,
  isService: true,
  text: `${service.name} ${service.title} ${service.keywords}`.toLowerCase(),
}));

const pages: TSearchEntry[] = SERVICE_LIST.flatMap((service) =>
  service.sections.flatMap(({ links }) =>
    links.map((link) => ({
      key: `${service.id}:${link.href}`,
      label: link.label,
      detail: service.title,
      href: link.href,
      service,
      isService: false,
      text: `${link.label} ${service.name} ${service.title}`.toLowerCase(),
    })),
  ),
);

export const SEARCH_GROUPS: TSearchGroup[] = [
  { value: "Services", items: services },
  { value: "Pages", items: pages },
];

/** Every word must be found. Without one, only the services are listed. */
export function matchesSearch(entry: TSearchEntry, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0 ? entry.isService : words.every((word) => entry.text.includes(word));
}

/** The search box of the top navigation: Option+S (Alt+S) focuses it, as on AWS. */
export function useServiceSearch() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // `code`: on a Mac, Option+S types another character.
      if (event.code !== "KeyS" || !event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const open = (entry: TSearchEntry | null) => {
    if (!entry) return;
    setQuery("");
    inputRef.current?.blur();
    router.push(entry.href);
  };

  return { inputRef, query, setQuery, open };
}
