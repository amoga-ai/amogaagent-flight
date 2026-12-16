import { defineChannel, POST } from "eve/channels";
import { parseAnswers } from "eve/client";
import { httpBasic, routeAuth } from "eve/channels/auth";
import { settings } from "../lib/agent-config.js";
import { runBotAgUi } from "../lib/bot-flows/agui-bot.js";

// AG-UI channel: POST /agui takes an AG-UI RunAgentInput and streams AG-UI events (SSE).
// Approvals: sent as a CUSTOM "approval_request" event; the chat resumes with forwardedProps.answer.

const AI_UI_CONTEXT = "UI mode: ai. Show results with the render_ui tool.";

type EveEvent = { type: string; data?: any };
type AgUiEvent = { type: string } & Record<string, unknown>;
type RunAgentInput = {
  threadId?: string;
  runId?: string;
  messages?: { id?: string; role?: string; content?: unknown }[];
  forwardedProps?: { uiMode?: unknown; answer?: { interactionId?: string; optionId?: string; text?: string } };
};

// Same login as the other web channels (AGENT_USER / AGENT_PASSWORD).
function chatAuth() {
  return [httpBasic({ username: process.env.AGENT_USER ?? "", password: process.env.AGENT_PASSWORD ?? "" })];
}

function readUiMode(value: unknown): "fixed" | "ai" {
  if (value === "ai" || value === "fixed") return value;
  return settings.ui.mode;
}

// Text of the latest user message (string content or text parts).
function lastUserText(messages: NonNullable<RunAgentInput["messages"]>) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    if (typeof m.content === "string") return m.content.trim();
    if (Array.isArray(m.content)) {
      return m.content.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : "")).join("").trim();
    }
  }
  return "";
}

// Maps each callId to its tool name from the session's recent events (needed after an approval).
async function recentToolNames(session: { stream(options: { startIndex?: number; follow?: boolean }): AsyncIterable<EveEvent> }) {
  const names = new Map<string, string>();
  for await (const event of session.stream({ startIndex: -50, follow: false })) {
    if (event.type === "call.requested") names.set(event.data?.callId, event.data?.capability?.name ?? "");
  }
  return names;
}

// Turns one delivery's Eve events into AG-UI events.
async function* toAgUi(
  events: AsyncIterable<EveEvent>,
  threadId: string,
  runId: string,
  knownToolNames = new Map<string, string>(),
): AsyncGenerator<AgUiEvent> {
  yield { type: "RUN_STARTED", threadId, runId };
  const partKinds = new Map<string, string>();
  const openText = new Set<string>();
  const toolNames = new Map(knownToolNames);
  const startedCalls = new Set<string>();
  const pendingCalls: string[] = [];
  let status = "completed";

  try {
    for await (const event of events) {
      const data = event.data ?? {};

      if (event.type === "call.requested") {
        const name = data.capability?.name ?? "";
        toolNames.set(data.callId, name);
        startedCalls.add(data.callId);
        pendingCalls.push(data.callId);
        yield { type: "TOOL_CALL_START", toolCallId: data.callId, toolCallName: name };
        if (data.input !== undefined) yield { type: "TOOL_CALL_ARGS", toolCallId: data.callId, delta: JSON.stringify(data.input) };
        yield { type: "TOOL_CALL_END", toolCallId: data.callId };
      }

      if (event.type === "content.delta") {
        if (data.kind) partKinds.set(data.partId, data.kind);
        if (partKinds.get(data.partId) !== "text") continue;
        if (!openText.has(data.partId)) {
          openText.add(data.partId);
          yield { type: "TEXT_MESSAGE_START", messageId: data.partId, role: "assistant" };
        }
        yield { type: "TEXT_MESSAGE_CONTENT", messageId: data.partId, delta: data.delta };
      }
      if (event.type === "content.completed" && openText.has(data.partId)) {
        openText.delete(data.partId);
        yield { type: "TEXT_MESSAGE_END", messageId: data.partId };
      }

      if (event.type === "call.settled") {
        const pendingIndex = pendingCalls.indexOf(data.callId);
        if (pendingIndex !== -1) pendingCalls.splice(pendingIndex, 1);
        if (!startedCalls.has(data.callId)) {
          startedCalls.add(data.callId);
          yield { type: "TOOL_CALL_START", toolCallId: data.callId, toolCallName: toolNames.get(data.callId) ?? "" };
          yield { type: "TOOL_CALL_END", toolCallId: data.callId };
        }
        const content = data.outcome === "completed" ? data.output ?? null : { outcome: data.outcome };
        yield { type: "TOOL_CALL_RESULT", messageId: `result-${data.callId}`, toolCallId: data.callId, role: "tool", content: JSON.stringify(content) };
      }

      if (event.type === "interaction.opened" && data.request?.options?.length) {
        yield {
          type: "CUSTOM",
          name: "approval_request",
          value: {
            interactionId: data.interactionId,
            toolCallId: data.callId ?? pendingCalls[pendingCalls.length - 1],
            title: data.request.title ?? "",
            prompt: data.request.prompt,
            options: data.request.options.map((o: { id: string; label: string; style?: string }) => ({ id: o.id, label: o.label, style: o.style })),
          },
        };
      }

      if (event.type === "turn.paused") { status = "paused"; break; }
      if (event.type === "turn.settled") break;
    }
    for (const id of openText) yield { type: "TEXT_MESSAGE_END", messageId: id };
    yield { type: "RUN_FINISHED", threadId, runId, result: { status } };
  } catch (error) {
    console.error("agui failed:", error);
    yield { type: "RUN_ERROR", message: "Agent error." };
  }
}

// Writes AG-UI events as Server-Sent Events.
function sse(events: AsyncIterable<AgUiEvent>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } });
}

export default defineChannel({
  routes: [
    POST("/agui", async (request, { attachSession, from }) => {
      if (!settings.agui?.enabled) return Response.json({ error: "AG-UI is turned off for this agent" }, { status: 404 });

      const auth = await routeAuth(request, chatAuth());
      if (auth instanceof Response) return auth;

      const input = (await request.json()) as RunAgentInput;
      const threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
      if (!threadId) return Response.json({ error: "threadId is required" }, { status: 400 });
      const runId = input.runId ?? crypto.randomUUID();
      if (settings.agentType === "bot") {
        return sse(runBotAgUi({
          threadId,
          runId,
          message: lastUserText(input.messages ?? []),
          answer: input.forwardedProps?.answer,
        }));
      }
      const uiMode = readUiMode(input.forwardedProps?.uiMode);
      const context = uiMode === "ai" ? [AI_UI_CONTEXT] : undefined;

      // Resume after an approval.
      const answer = input.forwardedProps?.answer;
      if (answer?.interactionId && answer.optionId) {
        const delivery = await from(threadId).respond(
          parseAnswers([{ interactionId: answer.interactionId, optionId: answer.optionId }]),
          { auth, context },
        );
        const toolNames = await recentToolNames(attachSession(delivery.sessionId));
        return sse(toAgUi(delivery.stream({ signal: request.signal }), threadId, runId, toolNames));
      }

      // New user message.
      const message = lastUserText(input.messages ?? []);
      if (!message) return Response.json({ error: "a user message is required" }, { status: 400 });
      const delivery = await from(threadId).send(message, { auth, context });
      return sse(toAgUi(delivery.stream({ signal: request.signal }), threadId, runId));
    }),
  ],
});