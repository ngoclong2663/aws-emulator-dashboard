"use client";

import { SearchIcon } from "lucide-react";

import { ServiceIcon } from "@/components/console/ServiceIcon";
import { Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from "@/components/ui/combobox";
import { InputGroupAddon } from "@/components/ui/input-group";
import { useHydrated } from "@/hooks/use-hydrated";

import { matchesSearch, SEARCH_GROUPS, type TSearchEntry, type TSearchGroup, useServiceSearch } from "./use-service-search";

/** Finds services and their pages by name. */
export function ServiceSearch() {
  const { inputRef, query, setQuery, open } = useServiceSearch();
  const isMac = useHydrated() && navigator.platform.startsWith("Mac");
  return (
    <Combobox<TSearchEntry>
      items={SEARCH_GROUPS}
      filter={matchesSearch}
      itemToStringLabel={(entry) => entry.label}
      value={null}
      onValueChange={open}
      inputValue={query}
      onInputValueChange={setQuery}
      autoHighlight
    >
      <ComboboxInput ref={inputRef} showTrigger={false} placeholder="Search" aria-label="Search services and pages" className="h-8 w-full max-w-[540px] min-w-0 bg-topnav text-topnav-title">
        <InputGroupAddon>
          <SearchIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupAddon align="inline-end" className="hidden lg:flex">
          <span className="text-xs whitespace-nowrap">{isMac ? "[Option+S]" : "[Alt+S]"}</span>
        </InputGroupAddon>
      </ComboboxInput>
      <ComboboxContent className="min-w-72">
        <ComboboxEmpty>No service or page has this name.</ComboboxEmpty>
        <ComboboxList className="max-h-[min(28rem,calc(var(--available-height)-1rem))]">
          {(group: TSearchGroup) => (
            <ComboboxGroup key={group.value} items={group.items}>
              <ComboboxLabel className="font-bold">{group.value}</ComboboxLabel>
              <ComboboxCollection>
                {(entry: TSearchEntry) => (
                  <ComboboxItem key={entry.key} value={entry} className="gap-2.5 py-1.5 pr-2">
                    <ServiceIcon service={entry.service} size="sm" />
                    <span className="shrink-0 font-semibold">{entry.label}</span>
                    <span className="truncate text-muted-foreground">{entry.detail}</span>
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
