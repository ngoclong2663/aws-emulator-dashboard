import { useState } from "react";

import { errorMessage } from "@/lib/form-errors";

import type { TSubscription } from "../types";
import { useUpdateSubscription } from "./use-sns";

/** Raw delivery applies to queues, HTTP and Firehose; SNS refuses it elsewhere. */
export const takesRaw = (protocol: string) => ["sqs", "http", "https", "firehose"].includes(protocol);

const isJsonObject = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
};

/** Only what changed is sent; SNS takes one attribute at a time. */
export function useEditSubscription(topicArn: string, s: TSubscription, onDone: () => void) {
  const update = useUpdateSubscription(topicArn);
  const [raw, setRaw] = useState(s.raw);
  const [filterPolicy, setFilterPolicy] = useState(s.filterPolicy ?? "");
  const [scope, setScope] = useState(s.filterPolicyScope);
  const [deadLetter, setDeadLetter] = useState(s.deadLetterQueueArn ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const filterInvalid = filterPolicy.trim() !== "" && !isJsonObject(filterPolicy);

  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setProblem(null);
    if (filterInvalid) return;
    const body = {
      arn: s.arn ?? "",
      ...(takesRaw(s.protocol) && raw !== s.raw ? { raw } : {}),
      ...(filterPolicy.trim() !== (s.filterPolicy ?? "") ? { filterPolicy: filterPolicy.trim() } : {}),
      ...(scope !== s.filterPolicyScope ? { filterPolicyScope: scope } : {}),
      ...(deadLetter && deadLetter !== (s.deadLetterQueueArn ?? "") ? { deadLetterQueueArn: deadLetter } : {}),
    };
    if (Object.keys(body).length === 1) return onDone();
    update.mutate(body, { onSuccess: onDone, onError: (err) => setProblem(errorMessage(err, "The subscription could not be changed")) });
  };

  return { raw, setRaw, filterPolicy, setFilterPolicy, scope, setScope, deadLetter, setDeadLetter, filterInvalid, problem, submit, pending: update.isPending };
}
