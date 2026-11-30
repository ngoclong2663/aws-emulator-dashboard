import "server-only";

import {
  paginateDescribeListeners,
  paginateDescribeRules,
  type Action,
  type Listener,
  type Rule,
  type RuleCondition,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TAction, TCondition, TListener, TRule } from "@/features/elb/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

function toCondition(c: RuleCondition): TCondition {
  const values =
    c.PathPatternConfig?.Values ??
    c.HostHeaderConfig?.Values ??
    c.HttpHeaderConfig?.Values ??
    c.HttpRequestMethodConfig?.Values ??
    c.SourceIpConfig?.Values ??
    c.QueryStringConfig?.Values?.map((v) => (v.Key ? `${v.Key}=${v.Value ?? ""}` : (v.Value ?? ""))) ??
    c.Values ??
    [];
  return { field: c.Field ?? "", header: c.HttpHeaderConfig?.HttpHeaderName || null, values };
}

function toAction(a: Action): TAction {
  const groups = a.ForwardConfig?.TargetGroups ?? (a.TargetGroupArn ? [{ TargetGroupArn: a.TargetGroupArn, Weight: 1 }] : []);
  const r = a.RedirectConfig;
  const f = a.FixedResponseConfig;
  return {
    type: a.Type ?? "",
    targetGroups: groups.map((g) => ({ arn: g.TargetGroupArn ?? "", weight: g.Weight ?? 1 })),
    redirect: r
      ? {
          protocol: r.Protocol ?? "#{protocol}",
          host: r.Host ?? "#{host}",
          port: r.Port ?? "#{port}",
          path: r.Path ?? "/#{path}",
          query: r.Query ?? "#{query}",
          statusCode: (r.StatusCode ?? "").replace("HTTP_", ""),
        }
      : null,
    fixedResponse: f ? { statusCode: f.StatusCode ?? "", contentType: f.ContentType || null, body: f.MessageBody || null } : null,
  };
}

const toRule = (r: Rule): TRule => ({
  arn: r.RuleArn ?? "",
  priority: r.IsDefault ? null : Number(r.Priority),
  conditions: (r.Conditions ?? []).map(toCondition),
  actions: (r.Actions ?? []).map(toAction),
});

async function toListener(l: Listener): Promise<TListener> {
  const { elb } = await getClients();
  const rules = await collect(paginateDescribeRules({ client: elb }, { ListenerArn: l.ListenerArn }), (p) => p.Rules);
  return {
    arn: l.ListenerArn ?? "",
    protocol: l.Protocol ?? "",
    port: l.Port ?? 0,
    sslPolicy: l.SslPolicy || null,
    certificateArns: (l.Certificates ?? []).map((c) => c.CertificateArn ?? ""),
    rules: rules.map(toRule).sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity)),
  };
}

/** Sorted by port, each with its rules in the order they are tried. */
export async function listenersOf(loadBalancerArn: string): Promise<TListener[]> {
  const { elb } = await getClients();
  const listeners = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: loadBalancerArn }), (p) => p.Listeners);
  return (await Promise.all(listeners.map(toListener))).sort((a, b) => a.port - b.port);
}
