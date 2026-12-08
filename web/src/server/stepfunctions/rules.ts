import "server-only";

import type { TAttempt, TCatch, TCheck, TExecutionStatus, TStateInfo, TStep, TWaiting } from "@/features/stepfunctions/types";

type TJson = Record<string, unknown>;
const isObj = (v: unknown): v is TJson => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "p24-fn" from a function name, ARN or partial ARN (with a version or alias). */
export function functionOf(v: string): string {
  const m = /^arn:aws:lambda:[^:]+:\d{12}:function:([^:]+)/.exec(v);
  if (m) return m[1];
  const p = /^\d{12}:function:([^:]+)/.exec(v);
  return p ? p[1] : v.split(":")[0];
}

/** An SQS queue URL as an ARN: https://host/<account>/<name> → arn:aws:sqs:<region>:<account>:<name>. */
export function queueArnOf(url: string, region: string): string | null {
  const m = /\/(\d{12})\/([^/?#]+)\/?$/.exec(url);
  return m ? `arn:aws:sqs:${region}:${m[1]}:${m[2]}` : null;
}

const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export type TNeed = { action: string; resource: string };
export type TTaskInfo = { target: string | null; waitsForToken: boolean; needs: TNeed[] };

/**
 * What a Task calls and the IAM actions its role needs, from its Resource and
 * Parameters. A parameter given by a path (`FunctionName.$`) is only known at run time,
 * so its resource is "*".
 */
export function taskInfo(resource: string, params: unknown, region: string, account: string): TTaskInfo {
  const p = isObj(params) ? params : {};
  const waitsForToken = resource.endsWith(".waitForTaskToken");
  const base = resource.replace(/\.(waitForTaskToken|sync(:2)?)$/, "");
  const direct = /^arn:aws:lambda:[^:]+:\d{12}:function:/.test(resource);
  if (direct) {
    const fn = functionOf(resource);
    return { target: `Lambda function ${fn}`, waitsForToken: false, needs: [{ action: "lambda:InvokeFunction", resource: `arn:aws:lambda:${region}:${account}:function:${fn}` }] };
  }
  const m = /^arn:aws:states:::(.+)$/.exec(base);
  if (!m) return { target: null, waitsForToken, needs: [] };
  const what = m[1];
  if (what === "lambda:invoke") {
    const name = str(p.FunctionName);
    const fn = name ? functionOf(name) : null;
    return { target: fn ? `Lambda function ${fn}` : "a Lambda function chosen at run time", waitsForToken, needs: [{ action: "lambda:InvokeFunction", resource: fn ? `arn:aws:lambda:${region}:${account}:function:${fn}` : "*" }] };
  }
  const svc = /^(sqs|sns|dynamodb|events|states):(\w+)$/.exec(what);
  if (svc) {
    const [, service, op] = svc;
    const action = `${service}:${upperFirst(op)}`;
    if (service === "sqs") {
      const url = str(p.QueueUrl);
      const arn = url ? queueArnOf(url, region) : null;
      return { target: arn ? `SQS queue ${arn.split(":").at(-1)}` : "an SQS queue chosen at run time", waitsForToken, needs: [{ action, resource: arn ?? "*" }] };
    }
    if (service === "sns") {
      const topic = str(p.TopicArn);
      return { target: topic ? `SNS topic ${topic.split(":").at(-1)}` : "an SNS topic chosen at run time", waitsForToken, needs: [{ action, resource: topic ?? "*" }] };
    }
    if (service === "dynamodb") {
      const table = str(p.TableName);
      return { target: table ? `DynamoDB table ${table}` : "a DynamoDB table chosen at run time", waitsForToken, needs: [{ action, resource: table ? `arn:aws:dynamodb:${region}:${account}:table/${table}` : "*" }] };
    }
    if (service === "events") {
      return { target: "EventBridge", waitsForToken, needs: [{ action, resource: `arn:aws:events:${region}:${account}:event-bus/default` }] };
    }
    const sm = str(p.StateMachineArn);
    return { target: sm ? `state machine ${sm.split(":").at(-1)}` : "a state machine chosen at run time", waitsForToken, needs: [{ action, resource: sm ?? "*" }] };
  }
  const sdk = /^aws-sdk:(\w+):(\w+)$/.exec(what);
  if (sdk) return { target: `${sdk[1]} ${upperFirst(sdk[2])}`, waitsForToken, needs: [{ action: `${sdk[1]}:${upperFirst(sdk[2])}`, resource: "*" }] };
  return { target: what, waitsForToken, needs: [] };
}

function retryText(r: unknown): string {
  if (!isObj(r)) return "";
  const errors = strs(r.ErrorEquals).join(", ") || "no errors";
  const max = typeof r.MaxAttempts === "number" ? r.MaxAttempts : 3;
  const interval = typeof r.IntervalSeconds === "number" ? r.IntervalSeconds : 1;
  const rate = typeof r.BackoffRate === "number" ? r.BackoffRate : 2;
  return `${errors}: up to ${plural(max, "more attempt")}, ${plural(interval, "second")} apart, ×${rate}`;
}

function catchesOf(state: TJson): TCatch[] {
  return (Array.isArray(state.Catch) ? state.Catch : []).flatMap((c) => (isObj(c) && typeof c.Next === "string" ? [{ errors: strs(c.ErrorEquals), next: c.Next }] : []));
}

function nextsOf(state: TJson): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === "string" && !out.includes(v)) out.push(v);
  };
  add(state.Next);
  if (Array.isArray(state.Choices)) for (const c of state.Choices) if (isObj(c)) add(c.Next);
  add(state.Default);
  for (const c of catchesOf(state)) add(c.next);
  return out;
}

export type TParsed = { startAt: string; timeoutSeconds: number | null; states: TStateInfo[]; tasks: { state: string; needs: TNeed[] }[] };

/**
 * The states of a definition in the order a run meets them: depth first from StartAt,
 * the main path before branches and catches; a Parallel's branches and a Map's steps
 * come right after their state, one level deeper. States never reached come last.
 */
export function parseDefinition(definition: string, region: string, account: string): TParsed {
  const d = JSON.parse(definition) as unknown;
  if (!isObj(d) || typeof d.StartAt !== "string" || !isObj(d.States)) throw new Error("The definition needs StartAt and States");
  const states: TStateInfo[] = [];
  const tasks: { state: string; needs: TNeed[] }[] = [];
  const walk = (machine: TJson, depth: number, parent: string | null) => {
    const all = isObj(machine.States) ? machine.States : {};
    const seen = new Set<string>();
    const order: string[] = [];
    const visit = (name: string) => {
      if (seen.has(name) || !isObj(all[name])) return;
      seen.add(name);
      order.push(name);
      for (const n of nextsOf(all[name] as TJson)) visit(n);
    };
    if (typeof machine.StartAt === "string") visit(machine.StartAt);
    const unreached = Object.keys(all).filter((n) => !seen.has(n));
    for (const name of [...order, ...unreached]) {
      const s = all[name];
      if (!isObj(s)) continue;
      const type = str(s.Type) ?? "?";
      const resource = type === "Task" ? str(s.Resource) : null;
      const info = resource ? taskInfo(resource, s.Parameters ?? s.Arguments, region, account) : null;
      states.push({
        name,
        type,
        depth,
        parent,
        next: nextsOf(s),
        end: s.End === true || type === "Succeed" || type === "Fail",
        unreachable: !seen.has(name),
        resource,
        target: info?.target ?? null,
        waitsForToken: info?.waitsForToken ?? false,
        retry: (Array.isArray(s.Retry) ? s.Retry : []).map(retryText).filter(Boolean),
        catches: catchesOf(s),
        timeoutSeconds: typeof s.TimeoutSeconds === "number" ? s.TimeoutSeconds : null,
      });
      if (info?.needs.length) tasks.push({ state: name, needs: info.needs });
      if (type === "Parallel" && Array.isArray(s.Branches)) for (const b of s.Branches) if (isObj(b)) walk(b, depth + 1, name);
      if (type === "Map") {
        const proc = isObj(s.ItemProcessor) ? s.ItemProcessor : isObj(s.Iterator) ? s.Iterator : null;
        if (proc) walk(proc, depth + 1, name);
      }
    }
  };
  walk(d, 0, null);
  return { startAt: d.StartAt, timeoutSeconds: typeof d.TimeoutSeconds === "number" ? d.TimeoutSeconds : null, states, tasks };
}

/** The raw state of one state, found anywhere in the definition (inside branches too). */
export function findState(definition: string, name: string): TJson | null {
  let d: unknown;
  try {
    d = JSON.parse(definition);
  } catch {
    return null;
  }
  const look = (machine: unknown): TJson | null => {
    if (!isObj(machine) || !isObj(machine.States)) return null;
    for (const [n, s] of Object.entries(machine.States)) {
      if (!isObj(s)) continue;
      if (n === name) return s;
      const inner = [...(Array.isArray(s.Branches) ? s.Branches : []), s.ItemProcessor, s.Iterator];
      for (const m of inner) {
        const hit = look(m);
        if (hit) return hit;
      }
    }
    return null;
  };
  return look(d);
}

// ---- The history ---------------------------------------------------------------------

export type THistoryEvent = {
  id: number;
  previousId: number | null;
  type: string;
  timestamp: string | null;
  /** The event's details object, whatever its name. */
  details: TJson;
};

const ms = (a: string | null, b: string | null) => (a && b ? new Date(b).getTime() - new Date(a).getTime() : null);

/** Leaves of a JSON value, with strings that hold JSON opened too. */
function leaves(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") {
    const t = v.trim();
    if ((t.startsWith("{") || t.startsWith("[")) && t.length < 300_000) {
      try {
        return leaves(JSON.parse(t), out);
      } catch {
        /* not JSON */
      }
    }
    out.push(v);
  } else if (Array.isArray(v)) for (const x of v) leaves(x, out);
  else if (isObj(v)) for (const x of Object.values(v)) leaves(x, out);
  return out;
}

/** The task token in a task's resolved parameters: a long opaque string. */
export function tokensIn(parameters: string | null): string[] {
  if (!parameters) return [];
  return [...new Set(leaves(parameters).filter((s) => /^[A-Za-z0-9+/=_-]{40,1024}$/.test(s)))];
}

const STATE_TYPES: Record<string, string> = {
  Task: "Task",
  Pass: "Pass",
  Choice: "Choice",
  Wait: "Wait",
  Parallel: "Parallel",
  Map: "Map",
  Succeed: "Succeed",
  Fail: "Fail",
};

/**
 * The steps of an execution from its history, in event order. A Parallel or Map that
 * was entered and not yet exited holds the states entered meanwhile (one level deeper);
 * an exit closes the newest open step of that name. Task events belong to the task their
 * previous event belongs to when that task is still open (AWS links events per branch),
 * otherwise to the newest open task (the emulator links each event to the one before it).
 */
export function stepsOf(events: THistoryEvent[], status: TExecutionStatus): { steps: TStep[]; waiting: TWaiting | null } {
  type TOpen = TStep & { scheduled: string | null; iterations: number[] };
  const steps: TOpen[] = [];
  const owner = new Map<number, number>();
  const containers: number[] = [];
  const openTask = () => {
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].type === "Task" && !steps[i].exited) return i;
    return -1;
  };
  for (const e of events) {
    const entered = /^(\w+)StateEntered$/.exec(e.type);
    if (entered && STATE_TYPES[entered[1]]) {
      let iteration: number | null = null;
      for (let i = containers.length - 1; i >= 0; i--) {
        const c = steps[containers[i]];
        if (c.type === "Map") {
          iteration = c.iterations.length ? Math.min(...c.iterations) : null;
          break;
        }
      }
      steps.push({
        name: str(e.details.name) ?? "?",
        type: entered[1],
        depth: containers.length,
        iteration,
        status: "running",
        entered: e.timestamp,
        exited: null,
        ms: null,
        input: str(e.details.input),
        output: null,
        attempts: [],
        scheduled: null,
        iterations: [],
      });
      const index = steps.length - 1;
      owner.set(e.id, index);
      if (entered[1] === "Parallel" || entered[1] === "Map") containers.push(index);
      continue;
    }
    const exited = /^(\w+)StateExited$/.exec(e.type);
    if (exited) {
      const name = str(e.details.name);
      let index = -1;
      for (let i = steps.length - 1; i >= 0; i--)
        if (!steps[i].exited && steps[i].type === exited[1] && (name === null || steps[i].name === name)) {
          index = i;
          break;
        }
      if (index < 0) continue;
      const step = steps[index];
      owner.set(e.id, index);
      step.exited = e.timestamp;
      step.ms = ms(step.entered, e.timestamp);
      step.output = str(e.details.output);
      const last = step.attempts.at(-1);
      step.status = last && !last.ok ? "caught" : "succeeded";
      const at = containers.lastIndexOf(index);
      if (at >= 0) containers.splice(at, 1);
      continue;
    }
    if (e.type === "MapIterationStarted" || e.type === "MapIterationSucceeded" || e.type === "MapIterationFailed" || e.type === "MapIterationAborted") {
      const name = str(e.details.name);
      const map = [...containers].reverse().map((i) => steps[i]).find((c) => c.type === "Map" && (name === null || c.name === name));
      if (map && typeof e.details.index === "number") {
        if (e.type === "MapIterationStarted") map.iterations.push(e.details.index);
        else map.iterations = map.iterations.filter((i) => i !== e.details.index);
      }
      continue;
    }
    if (!/^Task/.test(e.type)) continue;
    const linked = e.previousId !== null ? owner.get(e.previousId) : undefined;
    const index = linked !== undefined && steps[linked].type === "Task" && !steps[linked].exited ? linked : openTask();
    if (index < 0) continue;
    owner.set(e.id, index);
    const step = steps[index];
    if (e.type === "TaskScheduled") {
      step.scheduled = str(e.details.parameters);
      step.attempts.push({ started: e.timestamp, ended: null, ok: false, error: null, cause: null });
    } else if (e.type === "TaskSucceeded" || e.type === "TaskFailed" || e.type === "TaskTimedOut" || e.type === "TaskSubmitFailed" || e.type === "TaskStartFailed") {
      let a: TAttempt | undefined = step.attempts.at(-1);
      if (!a || a.ended) {
        a = { started: e.timestamp, ended: null, ok: false, error: null, cause: null };
        step.attempts.push(a);
      }
      a.ended = e.timestamp;
      a.ok = e.type === "TaskSucceeded";
      if (!a.ok) {
        a.error = str(e.details.error) ?? (e.type === "TaskTimedOut" ? "States.Timeout" : null);
        a.cause = str(e.details.cause);
      }
    }
  }
  const running = status === "RUNNING" || status === "PENDING_REDRIVE";
  for (const s of steps) if (!s.exited) s.status = running ? "running" : s.type === "Fail" || s.type === "Succeed" ? (s.type === "Fail" ? "failed" : "succeeded") : "failed";
  // The newest task still waiting for its token.
  let waiting: TWaiting | null = null;
  if (running) {
    for (const s of [...steps].reverse()) {
      if (s.exited || s.type !== "Task") continue;
      const tokens = tokensIn(s.scheduled);
      if (tokens.length) {
        waiting = { state: s.name, tokens, since: s.attempts.at(-1)?.started ?? s.entered };
        break;
      }
    }
  }
  const out: TStep[] = steps.map((s) => {
    const rest: Partial<typeof s> = { ...s };
    delete rest.scheduled;
    delete rest.iterations;
    return rest as TStep;
  });
  return { steps: out, waiting };
}

// ---- Why ------------------------------------------------------------------------------

/** "is not authorized to perform: lambda:InvokeFunction on resource: arn:…", from an AccessDenied cause. */
export function deniedOf(cause: string | null): { action: string; resource: string } | null {
  if (!cause) return null;
  const m = /is not authorized to perform: ([\w-]+:[\w*-]+) on resource: "?([^\s"]+?)"?(?: because|\s*\(|$)/.exec(cause);
  return m ? { action: m[1], resource: m[2] } : null;
}

/** A Lambda function's own error, from a TaskFailed cause: {"errorType":…,"errorMessage":…}. */
export function functionErrorOf(cause: string | null): { type: string; message: string } | null {
  if (!cause) return null;
  try {
    const c = JSON.parse(cause) as unknown;
    if (isObj(c) && (typeof c.errorMessage === "string" || typeof c.errorType === "string")) return { type: str(c.errorType) ?? "Error", message: str(c.errorMessage) ?? "" };
  } catch {
    /* not JSON */
  }
  return null;
}

const matches = (errors: string[], error: string) =>
  errors.includes(error) || errors.includes("States.ALL") || (errors.includes("States.TaskFailed") && error !== "States.Timeout" && !error.startsWith("States.Runtime"));

export type TExplainInput = {
  status: TExecutionStatus;
  error: string | null;
  cause: string | null;
  definition: string | null;
  roleName: string;
  steps: TStep[];
  waiting: TWaiting | null;
  ms: number | null;
  redriveCount: number;
};

const short = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
/** Ends a sentence with a period unless it already ends with one (or ? or !). */
const stop = (s: string) => (/[.?!…]$/.test(s) ? s : `${s}.`);

/** The checks that say why an execution ended as it did, and one sentence: the verdict. */
export function explainExecution(x: TExplainInput): { verdict: string; checks: TCheck[] } {
  const checks: TCheck[] = [];
  const seconds = x.ms !== null ? `${(x.ms / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} s` : null;
  // Every task that failed and was retried or caught, in order.
  for (const s of x.steps) {
    const failed = s.attempts.filter((a) => !a.ok && a.ended);
    if (!failed.length) continue;
    const last = failed.at(-1)!;
    const error = last.error ?? "an error";
    const raw = x.definition ? findState(x.definition, s.name) : null;
    const denied = deniedOf(last.cause);
    const fnErr = functionErrorOf(last.cause);
    if (denied) checks.push({ step: s.name, result: "fail", text: `The role ${x.roleName} may not ${denied.action} on ${denied.resource}: add that action to the role's policy.` });
    else if (fnErr) checks.push({ step: s.name, result: "fail", text: `The function raised ${fnErr.type}${fnErr.message ? `: ${short(fnErr.message)}` : ""}.` });
    else if (error === "States.Timeout") {
      const limit = raw && typeof raw.TimeoutSeconds === "number" ? ` (${num(raw.TimeoutSeconds)} s)` : "";
      const callback = raw && typeof raw.Resource === "string" && raw.Resource.endsWith(".waitForTaskToken");
      checks.push({
        step: s.name,
        result: "fail",
        text: callback ? `No callback came within its TimeoutSeconds${limit}: nothing sent SendTaskSuccess or SendTaskFailure with its task token.` : `The task ran longer than its TimeoutSeconds${limit}.`,
      });
    }
    else if (raw && typeof raw.Resource === "string" && raw.Resource.endsWith(".waitForTaskToken") && !error.startsWith("States."))
      checks.push({ step: s.name, result: "fail", text: `The callback answered with SendTaskFailure, error ${error}${last.cause ? `: ${stop(short(last.cause))}` : "."}` });
    else checks.push({ step: s.name, result: "fail", text: `The task failed with ${error}${last.cause ? `: ${stop(short(last.cause))}` : "."}` });
    const retriers = raw && Array.isArray(raw.Retry) ? raw.Retry.filter(isObj) : [];
    const retrier = retriers.find((r) => matches(strs(r.ErrorEquals), error));
    const attempts = s.attempts.length;
    if (retrier) checks.push({ step: s.name, result: "info", text: `Its Retry for ${strs(retrier.ErrorEquals).join(", ")} ran it ${plural(attempts - 1, "more time")} (MaxAttempts ${typeof retrier.MaxAttempts === "number" ? retrier.MaxAttempts : 3}): ${plural(failed.length, "attempt")} failed${s.attempts.some((a) => a.ok) ? ", then one succeeded" : ""}.` });
    else if (!s.attempts.some((a) => a.ok)) checks.push({ step: s.name, result: "info", text: retriers.length ? `None of its Retry rules matches ${error}.` : "It has no Retry, so it wasn't tried again." });
    if (!s.attempts.some((a) => a.ok)) {
      const catchers = raw && Array.isArray(raw.Catch) ? raw.Catch.filter(isObj) : [];
      const catcher = catchers.find((c) => matches(strs(c.ErrorEquals), error));
      if (catcher && s.status === "caught") checks.push({ step: s.name, result: "info", text: `Its Catch for ${strs(catcher.ErrorEquals).join(", ")} sent the error to ${str(catcher.Next) ?? "?"}.` });
      else if (s.status !== "running") checks.push({ step: s.name, result: "info", text: catchers.length ? `None of its Catch rules matches ${error}, so the execution failed.` : "It has no Catch, so the execution failed." });
    }
  }
  const lastStep = x.steps.filter((s) => s.depth === 0).at(-1);
  if (x.status === "SUCCEEDED") {
    const n = x.steps.length;
    const verdict = x.redriveCount > 0 ? `Succeeded after ${plural(x.redriveCount, "redrive")}, through ${plural(n, "state")}.` : `Succeeded${seconds ? ` in ${seconds}` : ""}, through ${plural(n, "state")}.`;
    return { verdict, checks: checks.map((c) => (c.result === "fail" ? { ...c, result: "info" } : c)) };
  }
  if (x.status === "RUNNING" || x.status === "PENDING_REDRIVE") {
    if (x.waiting) {
      const text = `The state ${x.waiting.state} waits for a callback: send success or failure with its task token.`;
      checks.push({ step: x.waiting.state, result: "info", text });
      return { verdict: text, checks };
    }
    const open = x.steps.filter((s) => s.status === "running").at(-1);
    const text = open ? (open.type === "Wait" ? `The state ${open.name} is waiting.` : `Running the state ${open.name}.`) : "Running.";
    return { verdict: text, checks };
  }
  if (x.status === "ABORTED") {
    const text = `Stopped by StopExecution${x.error ? ` with ${x.error}` : ""}${x.cause ? `: ${stop(short(x.cause))}` : "."}`;
    checks.push({ step: "Execution", result: "fail", text });
    return { verdict: text, checks };
  }
  if (x.status === "TIMED_OUT") {
    const text = "The execution ran longer than the state machine's TimeoutSeconds.";
    checks.push({ step: "Execution", result: "fail", text });
    return { verdict: text, checks };
  }
  // FAILED
  if (x.error === "States.Runtime") {
    const path = x.cause && /Invalid path '([^']+)'/.exec(x.cause);
    const where = x.cause && /executing the state '([^']+)'/.exec(x.cause);
    const choice = !!x.cause && /choice state/i.test(x.cause);
    const text = path
      ? `The state ${where ? where[1] : "?"} read ${path[1]}, which isn't in its input${choice ? ": guard the rule with IsPresent" : ""}. States.Runtime fails the execution, and no Retry or Catch can handle it.`
      : `A runtime error failed the execution: ${short(x.cause ?? "States.Runtime")}. No Retry or Catch can handle it.`;
    checks.push({ step: where ? where[1] : "Execution", result: "fail", text });
    return { verdict: text, checks };
  }
  if (lastStep?.type === "Fail") {
    const text = `It ended in the Fail state ${lastStep.name}${x.error ? `, with ${x.error}` : ""}${x.cause ? `: ${stop(short(x.cause))}` : "."}`;
    checks.push({ step: lastStep.name, result: "fail", text });
    const first = checks.find((c) => c.result === "fail" && c.step !== lastStep.name);
    return { verdict: first ? `${first.text} ${text}` : text, checks };
  }
  const first = checks.find((c) => c.result === "fail");
  if (first) return { verdict: `${first.step}: ${first.text}`, checks };
  const text = `Failed${x.error ? ` with ${x.error}` : ""}${x.cause ? `: ${stop(short(x.cause))}` : "."}`;
  checks.push({ step: "Execution", result: "fail", text });
  return { verdict: text, checks };
}
