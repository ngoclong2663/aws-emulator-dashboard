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

const isRegex = (c: RuleCondition) =>
  [c.RegexValues, c.PathPatternConfig?.RegexValues, c.HostHeaderConfig?.RegexValues, c.HttpHeaderConfig?.RegexValues].some((list) => (list?.length ?? 0) > 0);

function toCondition(c: RuleCondition): TCondition {
  // Regular expressions come in a list of their own, instead of the values.
  const lists = [
    c.PathPatternConfig?.Values,
    c.HostHeaderConfig?.Values,
    c.HttpHeaderConfig?.Values,
    c.HttpRequestMethodConfig?.Values,
    c.SourceIpConfig?.Values,
    c.QueryStringConfig?.Values?.map((v) => (v.Key ? `${v.Key}=${v.Value ?? ""}` : (v.Value ?? ""))),
    c.Values,
    c.PathPatternConfig?.RegexValues,
    c.HostHeaderConfig?.RegexValues,
    c.HttpHeaderConfig?.RegexValues,
    c.RegexValues,
  ];
  const values = lists.find((list) => list?.length) ?? [];
  return { field: c.Field ?? "", header: c.HttpHeaderConfig?.HttpHeaderName || null, values, regex: isRegex(c) };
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

/** A key or a keyless value with "=" in it would read as another pair. */
const isPlainQuery = (c: RuleCondition) =>
  (c.QueryStringConfig?.Values ?? []).every((v) => !v.Key?.includes("=") && (v.Key || !v.Value?.includes("=")));
const isPlainCondition = (c: RuleCondition) =>
  !isRegex(c) && isPlainQuery(c);

/** Editing replaces the conditions and the action, so the form must be able to show them completely. */
export function isEditableRule(r: Rule): boolean {
  const [action, ...more] = r.Actions ?? [];
  const known = ["forward", "redirect", "fixed-response"].includes(action?.Type ?? "");
  return !r.IsDefault && known && more.length === 0 && !r.Transforms?.length && (r.Conditions ?? []).length > 0 && (r.Conditions ?? []).every(isPlainCondition);
}

const toRule = (r: Rule): TRule => ({
  arn: r.RuleArn ?? "",
  priority: r.IsDefault ? null : Number(r.Priority),
  conditions: (r.Conditions ?? []).map(toCondition),
  actions: (r.Actions ?? []).map(toAction),
  transforms: (r.Transforms ?? []).map((t) => t.Type ?? ""),
  editable: isEditableRule(r),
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
