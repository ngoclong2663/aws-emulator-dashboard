import { useState } from "react";

import { jsonToPairs, pairsError, pairsToJson, type TPair } from "../pairs";
import { MAX_SECRET_CHARS } from "../schemas/secrets-schemas";
import { useRandomPassword } from "./use-secrets";

export type TValueMode = "pairs" | "text";

/** A secret value edited as key/value pairs (stored as JSON) or as plain text. */
export function useValueEditor(initial?: string) {
  const initialPairs = initial === undefined ? [{ key: "", value: "" }] : jsonToPairs(initial);
  const [mode, setMode] = useState<TValueMode>(initialPairs ? "pairs" : "text");
  const [pairs, setPairs] = useState<TPair[]>(initialPairs ?? []);
  const [text, setText] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const random = useRandomPassword();

  const switchMode = (next: TValueMode) => {
    if (next === mode) return;
    if (next === "text") {
      setText(pairsError(pairs) ? text : pairsToJson(pairs));
    } else {
      const parsed = text.trim() === "" ? [{ key: "", value: "" }] : jsonToPairs(text);
      // Converting would change the stored value, so the text stays as it is.
      if (!parsed) return setError("This text isn't a JSON object of strings, so it can't be shown as key/value pairs");
      setPairs(parsed);
    }
    setError(null);
    setMode(next);
  };

  /** The text to store, or null with `error` set. */
  const read = (): string | null => {
    const problem = mode === "pairs" ? pairsError(pairs) : text === "" ? "Enter a value" : null;
    const value = mode === "pairs" ? pairsToJson(pairs) : text;
    const message = problem ?? (value.length > MAX_SECRET_CHARS ? "A secret can be at most 65,536 characters" : null);
    setError(message);
    return message ? null : value;
  };

  /** Fills the last pair's value, or replaces the text. */
  const generate = async () => {
    try {
      const { password } = await random.mutateAsync();
      if (mode === "text") setText(password);
      else setPairs((current) => (current.length ? current.map((p, i) => (i === current.length - 1 ? { ...p, value: password } : p)) : [{ key: "password", value: password }]));
      setError(null);
    } catch {
      setError("A password could not be generated");
    }
  };

  return { mode, switchMode, pairs, setPairs, text, setText, error, setError, read, generate, generating: random.isPending };
}

export type TValueEditor = ReturnType<typeof useValueEditor>;
