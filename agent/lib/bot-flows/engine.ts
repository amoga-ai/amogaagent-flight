// Runtime-neutral bot-flow engine: runs steps until one needs the user, then returns the state to resume from.
import type { BotFlow, FlowState, Option, Step } from "./schema.js";

export type Flows = Record<string, BotFlow>;

export type Output =
  | { kind: "message"; text: string }
  | { kind: "card"; card: string; data: unknown }
  | { kind: "question"; type: "ask" | "approval"; prompt: string; options?: Option[] };

export type RunResult = {
  outputs: Output[];
  waiting: FlowState | null; // null = flow finished
};

export type Answer = { optionId?: string; text?: string };

// Given by the runtime (Eve: runs the action as a workflow step).
export type RunAction = (name: string, input: Record<string, unknown>) => Promise<unknown>;

const MAX_STEPS = 200;

export const DEFAULT_APPROVAL_OPTIONS: Option[] = [
  { id: "approve", label: "Approve", style: "primary" },
  { id: "cancel", label: "Cancel", style: "danger" },
];

// ---------- helpers ----------

export function findFlowByTrigger(flows: Flows, text: string): BotFlow | undefined {
  const t = text.trim().toLowerCase();
  return Object.values(flows).find(
    (f) =>
      f.id.toLowerCase() === t ||
      f.title.toLowerCase() === t ||
      f.trigger?.some((x) => x.toLowerCase() === t),
  );
}

export function mainFlows(flows: Flows): BotFlow[] {
  return Object.values(flows).filter((f) => f.main);
}

function getPath(vars: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (obj, key) => (obj && typeof obj === "object" ? (obj as Record<string, unknown>)[key] : undefined),
    vars,
  );
}

// "Hello {{name}}" -> "Hello Sam". Supports dot paths like {{leave.id}}.
export function fill(text: string, vars: Record<string, unknown>): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p: string) => {
    const v = getPath(vars, p);
    if (v == null) return "";
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  });
}

// Fills {{var}} inside action input. A value that is only "{{var}}" keeps its type (number, object...).
function fillDeep(value: unknown, vars: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
    return whole ? getPath(vars, whole[1]) : fill(value, vars);
  }
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, vars));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, vars)]));
  }
  return value;
}

function getFlow(flows: Flows, id: string): BotFlow {
  const flow = flows[id];
  if (!flow) throw new Error(`Unknown botflow: ${id}`);
  return flow;
}

function getStep(flow: BotFlow, id: string): Step {
  const step = flow.steps.find((s) => s.id === id);
  if (!step) throw new Error(`Unknown step "${id}" in botflow ${flow.id}`);
  return step;
}

function nextOf(flow: BotFlow, step: Step): string {
  if (step.next) return step.next;
  const i = flow.steps.findIndex((s) => s.id === step.id);
  return flow.steps[i + 1]?.id ?? "end";
}

// ---------- public API ----------

export async function startFlow(
  flows: Flows,
  flowId: string,
  runAction: RunAction,
  vars: Record<string, unknown> = {},
): Promise<RunResult> {
  const flow = getFlow(flows, flowId);
  const first = flow.steps[0];
  if (!first) return { outputs: [], waiting: null };
  return runFrom(flows, { flow: flowId, step: first.id, vars, stack: [] }, runAction);
}

export async function resumeFlow(
  flows: Flows,
  state: FlowState,
  answer: Answer,
  runAction: RunAction,
): Promise<RunResult> {
  const flow = getFlow(flows, state.flow);
  const step = getStep(flow, state.step);
  const vars = { ...state.vars };
  let goto: string;

  if (step.type === "ask") {
    vars[step.save] = answer.text ?? answer.optionId ?? "";
    goto = nextOf(flow, step);
  } else if (step.type === "approval") {
    const options = step.options ?? DEFAULT_APPROVAL_OPTIONS;
    const chosen = options.find((o) => o.id === answer.optionId);
    vars[step.id] = answer.optionId;
    // Unknown answer counts as deny (safe default).
    const denied =
      !chosen || chosen.style === "danger" || ["deny", "cancel", "reject"].includes(chosen.id);
    goto = denied ? (step.onDeny ?? "end") : nextOf(flow, step);
  } else {
    throw new Error(`Step "${step.id}" is not waiting for an answer`);
  }

  return runFrom(flows, { ...state, step: goto, vars }, runAction);
}

// ---------- the loop ----------

async function runFrom(flows: Flows, start: FlowState, runAction: RunAction): Promise<RunResult> {
  const outputs: Output[] = [];
  const vars = { ...start.vars };
  const stack = [...start.stack];
  let flowId = start.flow;
  let stepId = start.step;

  for (let n = 0; n < MAX_STEPS; n++) {
    // End of a flow: return to the parent flow if this was a subflow.
    if (stepId === "end") {
      const ret = stack.pop();
      if (!ret) return { outputs, waiting: null };
      flowId = ret.flow;
      stepId = ret.step;
      continue;
    }

    const flow = getFlow(flows, flowId);
    const step = getStep(flow, stepId);

    switch (step.type) {
      case "ask":
        outputs.push({ kind: "question", type: "ask", prompt: fill(step.prompt, vars), options: step.options });
        return { outputs, waiting: { flow: flowId, step: step.id, vars, stack } };

      case "approval":
        outputs.push({
          kind: "question",
          type: "approval",
          prompt: fill(step.prompt, vars),
          options: step.options ?? DEFAULT_APPROVAL_OPTIONS,
        });
        return { outputs, waiting: { flow: flowId, step: step.id, vars, stack } };

      case "action": {
        const input = fillDeep(step.input ?? {}, vars) as Record<string, unknown>;
        const result = await runAction(step.action, input);
        if (step.save) vars[step.save] = result;
        stepId = nextOf(flow, step);
        break;
      }

      case "card":
        outputs.push({ kind: "card", card: step.card, data: getPath(vars, step.data) });
        stepId = nextOf(flow, step);
        break;

      case "message":
        outputs.push({ kind: "message", text: fill(step.text, vars) });
        stepId = nextOf(flow, step);
        break;

      case "branch": {
        const hit = step.when.find((w) => getPath(vars, w.var) === w.equals);
        stepId = hit ? hit.goto : (step.else ?? nextOf(flow, step));
        break;
      }

      case "subflow": {
        const sub = getFlow(flows, step.flow);
        stack.push({ flow: flowId, step: nextOf(flow, step) });
        flowId = sub.id;
        stepId = sub.steps[0]?.id ?? "end";
        break;
      }
    }
  }

  throw new Error(`Botflow ${start.flow} ran more than ${MAX_STEPS} steps (loop?)`);
}