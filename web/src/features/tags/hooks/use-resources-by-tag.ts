import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { fromTagHref } from "@/features/designer/lib/links";

import { serviceLabel, typeLabel } from "../lib/labels";
import { useTaggedResources, useTags } from "./use-tags";

/** Select values can't be empty, and a tag value can: every value is sent as "=value". */
export const ANY_VALUE = "*";
export const ANY_SERVICE = "*";
const asOption = (value: string) => `=${value}`;

export type TResourcesView = "table" | "diagram" | "cost";

/** The tag and the view come from the URL. Without a tag: Project when it exists, else the first key, any value. */
export function useResourcesByTag(tagKey: string | null, tagValue: string | null, view: TResourcesView) {
  const router = useRouter();
  const tags = useTags();
  const keys = useMemo(() => tags.data?.tags ?? [], [tags.data]);
  const key = tagKey ?? (keys.find((k) => k.key === "Project") ?? keys[0])?.key ?? "";
  const value = tagKey ? tagValue : null;
  const resources = useTaggedResources(key, value);
  const [filter, setFilter] = useState("");
  const [service, setService] = useState(ANY_SERVICE);

  const go = (k: string, v: string | null, to: TResourcesView = view) => {
    const params = new URLSearchParams(k ? { key: k } : {});
    if (k && v !== null) params.set("value", v);
    if (to !== "table") params.set("view", to);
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
    openAsDesign: () => value !== null && router.push(fromTagHref(key, value)),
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
    view,
    chooseView: (to: TResourcesView) => go(tagKey ?? "", tagKey ? tagValue : null, to),
    chooseKey: (k: string) => go(k, null),
    chooseValue: (v: string) => go(key, v === ANY_VALUE ? null : v.slice(1)),
  };
}
