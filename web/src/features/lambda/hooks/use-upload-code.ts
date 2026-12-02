import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";

import { updateCodeApi } from "../api/lambda-api";
import { lambdaKeys } from "../query-keys";
import { useZipSource } from "./use-zip-source";

/** A new zip for a function. Its page then follows the change until it is done. */
export function useUploadCode(name: string, onDone: () => void) {
  const client = useQueryClient();
  const code = useZipSource();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const problem = code.problem();
    if (problem) return code.setError(problem);
    const body = new FormData();
    code.appendTo(body);
    setPending(true);
    try {
      await updateCodeApi(name, body);
      await client.invalidateQueries({ queryKey: lambdaKeys.function(name) });
      onDone();
    } catch (err) {
      const message = errorMessage(err, "The code could not be replaced");
      if (err instanceof ApiClientError && err.code !== "FUNCTION_NOT_READY") code.setError(message);
      else setError(message);
    } finally {
      setPending(false);
    }
  };

  return { code, pending, error, submit };
}
