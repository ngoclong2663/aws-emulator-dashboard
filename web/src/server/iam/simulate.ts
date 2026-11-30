import "server-only";

import { SimulatePrincipalPolicyCommand } from "@aws-sdk/client-iam";

import type { TSimulateBody } from "@/features/iam/schemas/iam-schemas";
import type { TSimulationResult } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";

import { collect } from "./paginate";

/** What the policies say. The emulator doesn't enforce every operation, but the simulator evaluates them all. */
export async function simulate(body: TSimulateBody): Promise<TSimulationResult[]> {
  const { iam } = await getClients();
  const results = await collect(
    (Marker) =>
      iam.send(
        new SimulatePrincipalPolicyCommand({
          PolicySourceArn: body.principalArn,
          ActionNames: body.actions,
          ResourceArns: body.resources.length ? body.resources : undefined,
          Marker,
        }),
      ),
    (p) => p.EvaluationResults,
  );
  return results.map((r) => ({
    action: r.EvalActionName ?? "",
    resource: r.EvalResourceName ?? "*",
    decision: r.EvalDecision ?? "",
    matched: (r.MatchedStatements ?? []).flatMap((m) => (m.SourcePolicyId ? [m.SourcePolicyId] : [])),
  }));
}
