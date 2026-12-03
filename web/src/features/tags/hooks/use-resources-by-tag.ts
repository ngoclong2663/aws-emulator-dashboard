import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { serviceLabel, typeLabel } from "../lib/labels";
import { useTaggedResources, useTags } from "./use-tags";

/** Select values can't be empty, and a tag value can: every value is sent as "=value". */
export const ANY_VALUE = "*";
export const ANY_SERVICE = "*";
const asOption = (value: string) => `=${value}`;

/** The tag comes from the URL. Without one: Project when it exists, else the first key, any value. */
export function useResourcesByTag(tagKey: string | null, tagValue: string | null) {
  const router = useRouter();
  const tags = useTags();
  const keys = useMemo(() => tags.data?.tags ?? [], [tags.data]);
  const key = tagKey ?? (keys.find((k) => k.key === "Project") ?? keys[0])?.key ?? "";
  const value = tagKey ? tagValue : null;
  const resources = useTaggedResources(key, value);
  const [filter, setFilter] = useState("");
  const [service, setService] = useState(ANY_SERVICE);

  const go = (k: string, v: string | null) => {
    const params = new URLSearchParams({ key: k });
    if (v !== null) params.set("value", v);
    router.replace(`/resources?${params}`, { scroll: false });
  };

  const known = keys.find((k) => k.key === key);
  const keyOptions = [
    ...keys.map((k) => ({ value: k.key, label: `${k.key} (${k.values.reduce((sum, v) => sum + v.count, 0)})` })),
    ...(key && !known ? [{ value: key, label: key }] : []),
  ];
  const values = known?.values ?? [];
  const valueOptions = [
    { value: ANY_VALUE, label: "All values" },
    ...values.map((v) => ({ value: asOption(v.value), label: `${v.value || "(empty)"} (${v.count})` })),
    ...(value !== null && !values.some((v) => v.value === value) ? [{ value: asOption(value), label: value || "(empty)" }] : []),
  ];

  const all = resources.data?.resources ?? [];
  const services = [...new Set(all.map(serviceLabel))].sort();
  const serviceOptions = [{ value: ANY_SERVICE, label: "All services" }, ...services.map((s) => ({ value: s, label: s }))];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter(
    (r) =>
      (service === ANY_SERVICE || serviceLabel(r) === service) &&
      (!needle || [r.name, r.id, r.arn, typeLabel(r.type), serviceLabel(r)].some((t) => t.toLowerCase().includes(needle))),
  );

  return {
    tags,
    resources,
    keys,
    key,
    value,
    valueOption: value === null ? ANY_VALUE : asOption(value),
    keyOptions,
    valueOptions,
    serviceOptions,
    service,
    setService,
    filter,
    setFilter,
    all,
    rows,
    chooseKey: (k: string) => go(k, null),
    chooseValue: (v: string) => go(key, v === ANY_VALUE ? null : v.slice(1)),
  };
}
