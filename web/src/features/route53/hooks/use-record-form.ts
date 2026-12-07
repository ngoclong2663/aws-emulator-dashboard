import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { errorMessage } from "@/lib/form-errors";

import { toInput } from "../lib/route53";
import { recordFormSchema, type TRecordForm } from "../schemas/route53-schemas";
import type { TRecord } from "../types";
import { useChangeRecords } from "./use-route53";

function initial(r: TRecord | null, zoneName: string): TRecordForm {
  return {
    name: r?.name ?? zoneName,
    type: (r?.type as TRecordForm["type"]) ?? "A",
    useAlias: Boolean(r?.alias),
    aliasTarget: r?.alias ? `${r.alias.dnsName} ${r.alias.zoneId}` : "",
    evaluateHealth: r?.alias?.evaluateHealth ?? false,
    values: r?.values.join("\n") ?? "",
    ttl: r?.ttl === null || r?.ttl === undefined ? "300" : String(r.ttl),
    policy: (r?.policy as TRecordForm["policy"]) ?? "simple",
    setId: r?.setId ?? "",
    weight: r?.weight === null || r?.weight === undefined ? "" : String(r.weight),
    region: r?.region ?? "",
    failover: r?.failover ?? "",
    location: r?.location ?? "",
    healthCheckId: r?.healthCheckId ?? "",
  };
}

/** Create, or edit by taking the old record out and putting the new one in, in one batch. */
export function useRecordForm(zoneId: string, zoneName: string, record: TRecord | null, onDone: () => void) {
  const change = useChangeRecords(zoneId);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useForm<TRecordForm, unknown, z.output<typeof recordFormSchema>>({ resolver: zodResolver(recordFormSchema), defaultValues: initial(record, zoneName) });
  const submit = form.handleSubmit((put) => {
    setProblem(null);
    change.mutate({ zoneId, put, ...(record ? { remove: toInput(record) } : {}) }, { onSuccess: onDone, onError: (err) => setProblem(errorMessage(err, "Route 53 refused the change")) });
  });
  /** Errors under the API's field names; an alias target's comes as "alias". */
  const errors = form.formState.errors as Partial<Record<string, { message?: string }>>;
  return { form, submit, errors, problem, pending: change.isPending };
}
