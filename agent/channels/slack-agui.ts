// Slack channel over AG-UI: Slack (Chat SDK) → the agent's AG-UI events (AI or bot) → standard Slack templates.
// UX from settings.json channels.slack: tool boxes, streamed text, "thinking" block, coloured card edges, footer.
import { cardToBlockKit, cardToFallbackText, createSlackAdapter } from "@chat-adapter/slack";
import { createMemoryState } from "@chat-adapter/state-memory";
import { Chat, type CardElement, type Thread } from "chat";
import { defineChannel, POST } from "eve/channels";
import { channelUx, settings } from "../lib/agent-config.js";
import { runAiTurn, type AgUiEvent, type EveRouteCtx } from "../lib/agui/events.js";
import { runBotAgUi } from "../lib/bot-flows/agui-bot.js";
import { approvalCard, flightActions, flightCard } from "../lib/cards.js";
import {
  ACTION_ANSWER, ACTION_SEND, answeredCard, footer, genericCard, questionCard, sendButtons, toolBox, type QuestionOption,
} from "../lib/ui/slack-templates.js";

// Any Chat SDK thread (message handlers and button events use different generic types).
type AnyThread = Thread<any, any>;
// A posted Slack card we can edit later.
type Sent = { edit: (card: CardElement, color?: string) => Promise<unknown> };

const ux = channelUx("slack");
const isBot = settings.agentType === "bot";

// Card edge colours (Slack attachment colour).
const COLOR = { accent: ux.accent, running: "#9ca3af", done: "#2eb886", failed: "#e01e5a", approved: "#2eb886", denied: "#e01e5a", answered: "#9ca3af" };

// Eve route context of the latest request (from / attachSession), used inside the Chat SDK handlers.
let routeCtx: EveRouteCtx | null = null;

// Open questions, keyed by a short id carried in the button value (Slack button values are size-limited).
type Pending = { interactionId: string; prompt: string; details: CardElement | null; options: QuestionOption[]; sent: Sent };
const pending = new Map<string, Pending>();
// Open text questions per Slack thread: the next reply in that thread answers it.
const textQuestion = new Map<string, string>();
// Tool call boxes kept across turns (an approval pauses the turn; the resumed turn updates the same box).
const toolBoxes = new Map<string, { sent: Sent; args: string }>();

type Answer = { interactionId: string; optionId?: string; text?: string };
type ToolEntry = { name: string; args: string; box?: Sent; show: boolean };

const parse = (value: unknown) => {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
};
// Removes the bot mention ("<@U123>") from the message text.
const clean = (text: string) => text.replace(/<@[A-Z0-9]+>/g, "").trim();

// Eve auth for Slack turns: the Slack app is the principal (anyone in the thread can continue or approve);
// the user who acted is kept as an attribute. Slack's signature was already checked by Chat SDK.
function slackAuth(userId: string | undefined) {
  return {
    authenticator: "slack-agui",
    principalType: "channel",
    principalId: "slack-agui",
    subject: userId,
    attributes: { platform: "slack", slackUserId: userId ?? "" },
  };
}

// ---------- Slack API (for coloured card edges, which Chat SDK can't post) ----------

async function slackApi(method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.AGUI_SLACK_BOT_TOKEN}`, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; error?: string; ts?: string };
  if (!json.ok) throw new Error(`Slack ${method} failed: ${json.error}`);
  return json;
}

// Chat SDK Slack thread ids look like "slack:<channel>:<thread ts>".
function slackTarget(thread: AnyThread) {
  const [, channel, threadTs] = thread.id.split(":");
  return { channel, threadTs };
}

// Posts a card with a coloured left edge in the thread; returns a handle to edit it (blocks and colour).
async function postCard(thread: AnyThread, card: CardElement, color: string): Promise<Sent> {
  const { channel, threadTs } = slackTarget(thread);
  const attachment = (c: CardElement, col: string) => [{ color: col, blocks: cardToBlockKit(c), fallback: cardToFallbackText(c) }];
  const res = await slackApi("chat.postMessage", { channel, thread_ts: threadTs, attachments: attachment(card, color) });
  return {
    edit: (next, nextColor) => slackApi("chat.update", { channel, ts: res.ts, attachments: attachment(next, nextColor ?? color) }),
  };
}

// ---------- streamed text ----------

// A text stream we can push into while Chat SDK posts it live to Slack.
function textStream() {
  const chunks: string[] = [];
  let done = false;
  let wake: (() => void) | null = null;
  const notify = () => { wake?.(); wake = null; };
  const iterable: AsyncIterable<string> = {
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (chunks.length) { yield chunks.shift()!; continue; }
        if (done) return;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
  return { iterable, push: (text: string) => { chunks.push(text); notify(); }, end: () => { done = true; notify(); } };
}

// ---------- questions ----------

// Posts a question or approval card and remembers it until it's answered.
async function ask(thread: AnyThread, value: any, tools: Map<string, ToolEntry>) {
  const key = crypto.randomUUID().slice(0, 8);
  const tool = value.toolCallId ? tools.get(value.toolCallId) : undefined;
  const details = tool ? approvalCard(tool.name, parse(tool.args)) : null;
  const prompt = String(value.prompt || "Please choose");
  const options: QuestionOption[] = value.options ?? [];
  const textAnswer = value.input === "text" || options.length === 0;
  const card = questionCard({ prompt, options, key, details, textAnswer });
  const sent = await postCard(thread, card, COLOR.accent);
  pending.set(key, { interactionId: value.interactionId, prompt, details, options, sent });
  if (textAnswer) textQuestion.set(thread.id, key);
  return { sent, card };
}

// Colour for an answered card.
const answerColor = (optionId?: string) =>
  optionId === "approve" ? COLOR.approved : ["deny", "cancel", "reject"].includes(optionId ?? "") ? COLOR.denied : COLOR.answered;

// ---------- one turn ----------

// Renders one turn's AG-UI events in the Slack thread; the last card gets a footer (tools used · time).
async function render(thread: AnyThread, events: AsyncIterable<AgUiEvent>, startedAt: number) {
  const streams = new Map<string, { push: (t: string) => void; end: () => void; posting: Promise<unknown> }>();
  const thinking = new Map<string, { text: string; started: number }>();
  const tools = new Map<string, ToolEntry>();
  const used: string[] = [];
  let last: { sent: Sent; card: CardElement } | null = null;

  for await (const e of events as AsyncIterable<any>) {
    switch (e.type) {
      // U2: reply text streams live into one Slack message.
      case "TEXT_MESSAGE_START": {
        const s = textStream();
        streams.set(e.messageId, { ...s, posting: thread.post(s.iterable) });
        break;
      }
      case "TEXT_MESSAGE_CONTENT":
        streams.get(e.messageId)?.push(e.delta ?? "");
        break;
      case "TEXT_MESSAGE_END": {
        const s = streams.get(e.messageId);
        streams.delete(e.messageId);
        s?.end();
        await s?.posting;
        break;
      }

      // U3: the model's reasoning as "Thought for Xs" + its last lines.
      case "THINKING_TEXT_MESSAGE_START":
        thinking.set(e.messageId, { text: "", started: Date.now() });
        break;
      case "THINKING_TEXT_MESSAGE_CONTENT": {
        const t = thinking.get(e.messageId);
        if (t) t.text += e.delta ?? "";
        break;
      }
      case "THINKING_TEXT_MESSAGE_END": {
        const t = thinking.get(e.messageId);
        thinking.delete(e.messageId);
        if (!t || !ux.showThinking || !t.text.trim()) break;
        const lines = t.text.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(-3).map((l) => `> ${l.slice(0, 160)}`);
        await thread.post({ markdown: `🧠 *Thought for ${((Date.now() - t.started) / 1000).toFixed(1)}s*\n${lines.join("\n")}` });
        break;
      }

      // U1: tool call boxes (grey while running, green when done, red if failed).
      case "TOOL_CALL_START": {
        const name = String(e.toolCallName ?? "");
        // Bots send cards as tool calls; Eve's internal tools (eve_*) and render_ui get no box.
        const internal = name.startsWith("eve_") || name === "render_ui";
        const kept = toolBoxes.get(e.toolCallId);
        tools.set(e.toolCallId, { name, args: kept?.args ?? "", box: kept?.sent, show: !isBot && ux.showToolStatus && !internal });
        if (!isBot && !internal) used.push(name);
        break;
      }
      case "TOOL_CALL_ARGS": {
        const tool = tools.get(e.toolCallId);
        if (tool) tool.args += e.delta ?? "";
        break;
      }
      case "TOOL_CALL_END": {
        // Post the box once the input is complete, so it can show the input.
        const tool = tools.get(e.toolCallId);
        if (tool?.show && !tool.box) {
          tool.box = await postCard(thread, toolBox(tool.name, "running", parse(tool.args)), COLOR.running);
          toolBoxes.set(e.toolCallId, { sent: tool.box, args: tool.args });
        }
        break;
      }
      case "TOOL_CALL_RESULT": {
        const tool = tools.get(e.toolCallId);
        if (!tool) break;
        const output = parse(e.content);
        const failed = !!output && typeof output === "object" && Object.keys(output).length === 1 && "outcome" in output;
        await tool.box?.edit(toolBox(tool.name, failed ? "failed" : "done", parse(tool.args)), failed ? COLOR.failed : COLOR.done);
        toolBoxes.delete(e.toolCallId);
        if (failed || tool.name === "render_ui" || tool.name.startsWith("eve_")) break; // fixed mode: AI layouts are not drawn in Slack
        // Agent card by tool name; bots fall back to the generic card.
        const card = flightCard(tool.name, output) ?? (isBot ? genericCard(tool.name, output, settings.limits?.maxTableRows ?? 10) : null);
        if (card) {
          const actions = flightActions(tool.name, output);
          if (actions.length) card.children.push(sendButtons(actions));
          last = { sent: await postCard(thread, card, COLOR.accent), card };
        }
        break;
      }

      case "CUSTOM":
        if (e.name === "approval_request") last = await ask(thread, e.value ?? {}, tools);
        break;
      case "RUN_ERROR":
        await thread.post("⚠️ Something went wrong. Please try again.");
        break;
    }
  }

  // Close any text stream left open.
  for (const s of streams.values()) { s.end(); await s.posting; }

  // U1: footer on the last card — tools used in this turn and how long it took.
  if (last && used.length) {
    last.card.children.push(footer(used, Date.now() - startedAt));
    await last.sent.edit(last.card).catch(() => {});
  }
}

// Runs one turn (new message or answer) for this Slack thread and renders it.
async function turn(thread: AnyThread, input: { message?: string; answer?: Answer; userId?: string }) {
  const startedAt = Date.now();
  const threadId = `slack-${thread.id}`.replace(/[^A-Za-z0-9_-]/g, "-");
  const runId = crypto.randomUUID();
  if (ux.showThinking) await thread.startTyping("Working…").catch(() => {});

  if (isBot) {
    await render(thread, runBotAgUi({ threadId, runId, message: input.message ?? "", answer: input.answer }), startedAt);
    return;
  }
  if (!routeCtx) throw new Error("Slack channel: no Eve route context yet");
  // Answers (button or typed text) resume the open question; anything else is a new message.
  const events = await runAiTurn(routeCtx, {
    threadId, runId, uiMode: ux.ui, auth: slackAuth(input.userId),
    message: input.answer ? undefined : input.message ?? "",
    answer: input.answer,
  });
  await render(thread, events, startedAt);
}

// ---------- Chat SDK bot ----------

let bot: Chat | null = null;
function getBot(): Chat {
  if (bot) return bot;
  bot = new Chat({
    userName: "agent",
    adapters: {
      slack: createSlackAdapter({
        botToken: process.env.AGUI_SLACK_BOT_TOKEN,
        signingSecret: process.env.AGUI_SLACK_SIGNING_SECRET,
      }),
    },
    state: createMemoryState(),
  });

  // @mention: follow the whole thread from now on, then answer.
  bot.onNewMention(async (thread, message) => {
    await thread.subscribe();
    await turn(thread, { message: clean(message.text), userId: message.author.userId });
  });

  // Replies in a followed thread: answer an open text question, or start a new turn.
  bot.onSubscribedMessage(async (thread, message) => {
    if (message.author.isMe) return;
    const key = textQuestion.get(thread.id);
    const open = key ? pending.get(key) : undefined;
    if (key && open) {
      textQuestion.delete(thread.id);
      pending.delete(key);
      const text = clean(message.text);
      await open.sent.edit(answeredCard({ prompt: open.prompt, details: open.details, answer: text, by: message.author.userId }), COLOR.answered);
      await turn(thread, { answer: { interactionId: open.interactionId, text }, userId: message.author.userId });
      return;
    }
    await turn(thread, { message: clean(message.text), userId: message.author.userId });
  });

  // Button clicks: answer a question, or send a message (e.g. "Book flight UA543").
  bot.onAction(async (event) => {
    const thread = event.thread;
    if (!thread) return;
    if (event.actionId.startsWith(ACTION_SEND)) {
      const text = event.value ?? "";
      await thread.post({ markdown: `💬 <@${event.user.userId}>: ${text}` });
      await turn(thread, { message: text, userId: event.user.userId });
      return;
    }
    if (event.actionId.startsWith(ACTION_ANSWER)) {
      const [key, optionId] = (event.value ?? "").split("|");
      const open = pending.get(key);
      if (!open) {
        await thread.post("This question was already answered or has expired.");
        return;
      }
      pending.delete(key);
      textQuestion.delete(thread.id);
      const label = open.options.find((o) => o.id === optionId)?.label ?? optionId;
      await open.sent.edit(
        answeredCard({ prompt: open.prompt, details: open.details, answer: label, optionId, by: event.user.userId }),
        answerColor(optionId),
      );
      await turn(thread, { answer: { interactionId: open.interactionId, optionId }, userId: event.user.userId });
    }
  });

  return bot;
}

export default defineChannel({
  routes: [
    // Slack Events + Interactivity request URL: <agent url>/slack-agui
    POST("/slack-agui", async (request, ctx) => {
      if (!ux.enabled) return Response.json({ error: "Slack is turned off for this agent" }, { status: 404 });
      routeCtx = ctx as unknown as EveRouteCtx;
      return getBot().webhooks.slack(request, {
        // Answer Slack within 3 seconds; keep handling the message in the background.
        waitUntil: (task) => {
          void task.catch((error) => console.error("slack-agui failed:", error));
        },
      });
    }),
  ],
});