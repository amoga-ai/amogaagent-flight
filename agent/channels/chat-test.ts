// agent/channels/chat-test.ts: AI SDK channel for the AI SDK chat. Streams replies, cards (fixed json-render specs, or the AI's render_ui spec in AI UI mode) and booking approvals as AI SDK chunks.
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { defineChannel, POST } from "eve/channels";
import { parseAnswers } from "eve/client";
import { httpBasic, routeAuth } from "eve/channels/auth";
import { flightSpec } from "../lib/flight-spec.js";

// Flight tools whose results get a fixed card in fixed UI mode.
const FLIGHT_TOOLS = new Set(["search_flights", "check_flight_status", "get_airport_info", "check_baggage_allowance", "book_flight"]);

// Same note the Eve web chat sends in AI UI mode.
const AI_UI_CONTEXT = "UI mode: ai. Show results with the render_ui tool.";

type EveEvent = { type: string; data?: any };
type UiMode = "fixed" | "ai";

// Same login as the Eve web channel (AGENT_USER / AGENT_PASSWORD).
function chatAuth() {
  return [httpBasic({ username: process.env.AGENT_USER ?? "", password: process.env.AGENT_PASSWORD ?? "" })];
}

// Reads the UI mode sent by the chat proxy; anything else means fixed.
function readUiMode(value: unknown): UiMode {
  return value === "ai" ? "ai" : "fixed";
}

// Reads the session's recent events and maps each callId to its tool name, so results after an approval keep their tool name.
async function recentToolNames(session: { stream(options: { startIndex?: number; follow?: boolean }): AsyncIterable<EveEvent> }) {
  const names = new Map<string, string>();
  for await (const event of session.stream({ startIndex: -50, follow: false })) {
    if (event.type === "call.requested") names.set(event.data?.callId, event.data?.capability?.name ?? "");
  }
  return names;
}

// Turns one delivery's Eve events into AI SDK chunks: text, cards and approvals.
function toUIStream(events: AsyncIterable<EveEvent>, uiMode: UiMode, knownToolNames = new Map<string, string>()) {
  return createUIMessageStream({
    onError: (error) => {
      console.error("chat-test failed:", error);
      return "Flight agent error.";
    },
    execute: async ({ writer }) => {
      const partKinds = new Map<string, string>();
      const openText = new Set<string>();
      const toolNames = new Map(knownToolNames);

      writer.write({ type: "start" });
      for await (const event of events) {
        const data = event.data ?? {};

        // Remembers each call's tool name, since call.settled only has the callId.
        if (event.type === "call.requested") {
          toolNames.set(data.callId, data.capability?.name ?? "");
        }

        // Streams reply text. Reasoning parts are skipped.
        if (event.type === "content.delta") {
          if (data.kind) partKinds.set(data.partId, data.kind);
          if (partKinds.get(data.partId) !== "text") continue;
          if (!openText.has(data.partId)) {
            writer.write({ type: "text-start", id: data.partId });
            openText.add(data.partId);
          }
          writer.write({ type: "text-delta", id: data.partId, delta: data.delta });
        }
        if (event.type === "content.completed" && openText.has(data.partId)) {
          writer.write({ type: "text-end", id: data.partId });
          openText.delete(data.partId);
        }

        // Cards: the AI's own spec in AI mode, fixed flight cards in fixed mode.
        if (event.type === "call.settled" && data.outcome === "completed") {
          const tool = toolNames.get(data.callId);
          if (uiMode === "ai" && tool === "render_ui" && data.output?.spec) {
            writer.write({ type: "data-ai-ui", data: data.output.spec } as never);
          } else if (uiMode === "fixed" && tool && FLIGHT_TOOLS.has(tool) && data.output !== undefined) {
            writer.write({ type: "data-spec", data: flightSpec(tool, data.output) } as never);
          }
        }

        // Sends a booking approval in the shape the chat's ApprovalCard reads.
        if (event.type === "interaction.opened" && data.request?.options?.length) {
          writer.write({
            type: "data-approval",
            data: {
              requestId: data.interactionId,
              prompt: data.request.prompt,
              purpose: data.request.title ?? "",
              options: data.request.options.map((o: { id: string; label: string }) => ({ id: o.id, label: o.label })),
            },
          } as never);
        }

        // The turn is waiting for approval or has finished.
        if (event.type === "turn.paused" || event.type === "turn.settled") break;
      }
      for (const id of openText) writer.write({ type: "text-end", id });
      writer.write({ type: "finish" });
    },
  });
}

export default defineChannel({
  routes: [
    // Sends a question and streams the reply.
    POST("/chat-test/:threadId", async (request, { from, params }) => {
      const auth = await routeAuth(request, chatAuth());
      if (auth instanceof Response) return auth;

      const body = (await request.json()) as { message?: unknown; uiMode?: unknown };
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return Response.json({ ok: false, error: "message is required" }, { status: 400 });

      const uiMode = readUiMode(body.uiMode);
      const delivery = await from(params.threadId).send(message, {
        auth,
        context: uiMode === "ai" ? [AI_UI_CONTEXT] : undefined,
      });
      return createUIMessageStreamResponse({ stream: toUIStream(delivery.stream({ signal: request.signal }), uiMode) });
    }),

    // Answers an approval (Approve or Deny), then streams the resumed reply.
    POST("/chat-test/:threadId/answer", async (request, { attachSession, from, params }) => {
      const auth = await routeAuth(request, chatAuth());
      if (auth instanceof Response) return auth;

      const body = (await request.json()) as { requestId?: string; optionId?: string; uiMode?: unknown };
      if (!body.requestId || !body.optionId) {
        return Response.json({ ok: false, error: "requestId and optionId are required" }, { status: 400 });
      }

      const uiMode = readUiMode(body.uiMode);
      const delivery = await from(params.threadId).respond(
        parseAnswers([{ interactionId: body.requestId, optionId: body.optionId }]),
        { auth, context: uiMode === "ai" ? [AI_UI_CONTEXT] : undefined },
      );
      const toolNames = await recentToolNames(attachSession(delivery.sessionId));
      return createUIMessageStreamResponse({ stream: toUIStream(delivery.stream({ signal: request.signal }), uiMode, toolNames) });
    }),
  ],
});