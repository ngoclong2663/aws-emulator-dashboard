import { useMemo, useState } from "react";

/** A name filter and a single selection over a list, for the Cloudscape "select then act" tables. */
export function useFilteredSelection<TItem>(items: TItem[], nameOf: (item: TItem) => string) {
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? items.filter((item) => nameOf(item).toLowerCase().includes(needle)) : items;
  }, [items, filter, nameOf]);
  const selected = items.find((item) => nameOf(item) === selectedName) ?? null;
  return { filter, setFilter, visible, selected, setSelectedName };
}
