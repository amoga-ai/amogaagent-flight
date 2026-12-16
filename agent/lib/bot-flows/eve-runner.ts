// Bot runner for channels: loads botflows/*.json and runs one segment as an Eve workflow.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { start } from "eve/workflow/api";
import type { BotFlow, FlowState } from "./schema.js";
import type { Answer, Flows, RunResult } from "./engine.js";
import { runBotSegment } from "./workflow.js";

const BOTFLOWS_DIR = join(process.cwd(), "botflows");

// Read every botflows/*.json (BOM-safe). Read on each call, so JSON edits apply without a restart.
export function loadFlows(): Flows {
  const flows: Flows = {};
  if (!existsSync(BOTFLOWS_DIR)) return flows;
  for (const file of readdirSync(BOTFLOWS_DIR).filter((f) => f.endsWith(".json"))) {
    const text = readFileSync(join(BOTFLOWS_DIR, file), "utf8").replace(/^\uFEFF/, "");
    const flow = JSON.parse(text) as BotFlow;
    if (!flow.id || !Array.isArray(flow.steps)) {
      throw new Error(`botflows/${file}: needs "id" and "steps"`);
    }
    if (flows[flow.id]) throw new Error(`botflows/${file}: duplicate flow id "${flow.id}"`);
    flows[flow.id] = flow;
  }
  return flows;
}

export async function runBotStart(
  flowId: string,
  vars: Record<string, unknown> = {},
): Promise<{ runId: string; result: RunResult }> {
  const run = await start(runBotSegment, [{ flows: loadFlows(), start: { flowId, vars } }]);
  return { runId: run.runId, result: await run.returnValue };
}

export async function runBotResume(
  state: FlowState,
  answer: Answer,
): Promise<{ runId: string; result: RunResult }> {
  const run = await start(runBotSegment, [{ flows: loadFlows(), resume: { state, answer } }]);
  return { runId: run.runId, result: await run.returnValue };
}