import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { errorMessage } from "@/lib/form-errors";

import { sendRequestApi } from "../api/apigateway-api";
import { issuesOf } from "../lib/form";
import { apigatewayKeys } from "../query-keys";
import { METHODS, requestSchema } from "../schemas/apigateway-schemas";
import type { TRequestResult } from "../types";

export type TMethod = (typeof METHODS)[number];
export type TPreset = { label: string; method: TMethod; path: string };

/** "Name: value" per line → headers; a line without ":" stays a problem for the schema. */
const headersOf = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(":");
      return i < 0 ? { name: l, value: "" } : { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
    });

/** A route key or resource path as a request: variables get sample values. */
export const sampleOf = (method: string, path: string): { method: TMethod; path: string } => ({
  method: (METHODS as readonly string[]).includes(method) ? (method as TMethod) : "GET",
  path: path.replace(/\{[^}]+\+\}/g, "a/b").replace(/\{[^}]+\}/g, "1"),
});

/** Each reply is kept, newest first, so a 200 then a 429 shows throttling at work. */
export function useSendRequest(id: string, kind: "http" | "rest", firstStage: string, first: TPreset | null) {
  const client = useQueryClient();
  const [stage, setStage] = useState(firstStage);
  const [method, setMethod] = useState<TMethod>(first?.method ?? "GET");
  const [path, setPath] = useState(first?.path ?? "/");
  const [query, setQuery] = useState("");
  const [headers, setHeaders] = useState("");
  const [body, setBody] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [replies, setReplies] = useState<(TRequestResult & { at: number; method: string })[]>([]);

  const applyPreset = (p: TPreset) => {
    setMethod(p.method);
    setPath(p.path);
  };

  const send = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    const parsed = requestSchema.safeParse({ id, kind, stage, method, path, query, headers: headersOf(headers), body });
    if (!parsed.success) {
      const found = issuesOf(parsed.error);
      const headerIssue = Object.entries(found).find(([k]) => k.startsWith("headers"));
      setIssues({ ...found, ...(headerIssue ? { headers: headerIssue[1] } : {}) });
      return;
    }
    setIssues({});
    setError(null);
    setPending(true);
    try {
      const reply = await sendRequestApi(parsed.data);
      setReplies((all) => [{ ...reply, at: Date.now(), method }, ...all].slice(0, 6));
      // A call counts against a usage plan's quota.
      void client.invalidateQueries({ queryKey: apigatewayKeys.plans() });
    } catch (err) {
      setError(errorMessage(err, "The request could not be sent"));
    } finally {
      setPending(false);
    }
  };

  return { stage, setStage, method, setMethod, path, setPath, query, setQuery, headers, setHeaders, body, setBody, issues, error, pending, replies, send, applyPreset };
}
