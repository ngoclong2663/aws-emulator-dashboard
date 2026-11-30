import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { errorMessage } from "@/lib/form-errors";

import { deleteNextApi } from "../api/vpc-api";
import { vpcKeys } from "../query-keys";
import type { TDeleted } from "../types";

/** More layers than a VPC has; stops a loop that makes no progress. */
const MAX_STEPS = 50;

/** Deletes a VPC layer by layer. Stopping (an error, a closed tab) is safe: deleting again resumes. */
export function useDeleteVpc(id: string) {
  const queryClient = useQueryClient();
  const [deleted, setDeleted] = useState<TDeleted[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (): Promise<boolean> => {
    setRunning(true);
    setError(null);
    try {
      for (let i = 0; i < MAX_STEPS; i += 1) {
        const step = await deleteNextApi(id);
        setDeleted((current) => [...current, ...step.deleted]);
        if (step.done) {
          queryClient.removeQueries({ queryKey: vpcKeys.topology(id) });
          await queryClient.invalidateQueries({ queryKey: vpcKeys.list() });
          return true;
        }
      }
      setError("The VPC still has resources after many steps. Try again.");
    } catch (err) {
      setError(errorMessage(err, "The VPC could not be deleted"));
      await queryClient.invalidateQueries({ queryKey: vpcKeys.all });
    } finally {
      setRunning(false);
    }
    return false;
  };

  return { run, running, deleted, error };
}
