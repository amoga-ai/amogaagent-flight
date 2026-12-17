// Slack channel over AG-UI: Slack (Chat SDK) → the agent's AG-UI events (AI or bot) → standard Slack templates.
// UX comes from settings.json channels.slack (enabled, ui, showToolStatus, showThinking).
import { createSlackAdapter } from "@chat-adapter/slack";
import { createMemoryState } from "@chat-adapter/state-memory";
import { Chat, type CardElement, type Thread } from "chat";
import { defineChannel, POST } from "eve/channels";
import { channelUx, settings } from "../lib/agent-config.js";
import { runAiTurn, type AgUiEvent, type EveRouteCtx } from "../lib/agui/events.js";
import { runBotAgUi } from "../lib/bot-flows/agui-bot.js";
import { approvalCard, flightActions, flightCard } from "../lib/cards.js";
import {
  ACTION_ANSWER, ACTION_SEND, answeredCard, genericCard, questionCard, sendButtons, toolStatus, type QuestionOption,
} from "../lib/ui/slack-templates.js";

// Any Chat SDK thread (message handlers and button events use different generic types).
type AnyThread = Thread<any, any>;

const ux = channelUx("slack");
const isBot = settings.agentType === "bot";

// Eve route context of the latest request (from / attachSession), used inside the Chat SDK handlers.
let routeCtx: EveRouteCtx | null = null;

// Open questions, keyed by a short id carried in the button value (Slack button values are size-limited).
type Pending = { interactionId: string; prompt: string; details: CardElement | null; options: QuestionOption[]; edit: (card: CardElement) => Promise<unknown> };
const pending = new Map<string, Pending>();
const statusLines = new Map<string, { edit: (m: any) => Promise<unknown> }>();
// Open text questions per Slack thread: the next reply in that thread answers it.
const textQuestion = new Map<string, string>();

type Answer = { interactionId: string; optionId?: string; text?: string };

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

// Posts a question or approval card and remembers it until it's answered.
async function ask(thread: AnyThread, value: any, tools: Map<string, { name: string; args: string }>) {
  const key = crypto.randomUUID().slice(0, 8);
  const tool = value.toolCallId ? tools.get(value.toolCallId) : undefined;
  const details = tool ? approvalCard(tool.name, parse(tool.args)) : null;
  const prompt = String(value.prompt || "Please choose");
  const options: QuestionOption[] = value.options ?? [];
  const textAnswer = value.input === "text" || options.length === 0;
  const sent = await thread.post(questionCard({ prompt, options, key, details, textAnswer }));
  pending.set(key, { interactionId: value.interactionId, prompt, details, options, edit: (card) => sent.edit(card) });
  if (textAnswer) textQuestion.set(thread.id, key);
}

// Renders one turn's AG-UI events in the Slack thread.
async function render(thread: AnyThread, events: AsyncIterable<AgUiEvent>) {
  const texts = new Map<string, string>();
  const tools = new Map<string, { name: string; args: string; status?: { edit: (m: any) => Promise<unknown> } }>();

  for await (const e of events as AsyncIterable<any>) {
    switch (e.type) {
      case "TEXT_MESSAGE_START":
        texts.set(e.messageId, "");
        break;
      case "TEXT_MESSAGE_CONTENT":
        texts.set(e.messageId, (texts.get(e.messageId) ?? "") + (e.delta ?? ""));
        break;
      case "TEXT_MESSAGE_END": {
        const text = texts.get(e.messageId)?.trim();
        texts.delete(e.messageId);
        if (text) await thread.post({ markdown: text });
        break;
      }
      case "TOOL_CALL_START": {
        const name = String(e.toolCallName ?? "");
        const entry: { name: string; args: string; status?: { edit: (m: any) => Promise<unknown> } } = { name, args: "" };
        tools.set(e.toolCallId, entry);
        // Bots send cards as tool calls; only AI tools get a status line.
        const internal = name.startsWith("eve_");
        const existing = statusLines.get(e.toolCallId);
        if (existing) entry.status = existing;
        else if (!isBot && ux.showToolStatus && name !== "render_ui" && !internal) {
          entry.status = await thread.post(toolStatus(name, "running"));
          statusLines.set(e.toolCallId, entry.status);
        }
        break;
      }
      case "TOOL_CALL_ARGS": {
        const tool = tools.get(e.toolCallId);
        if (tool) tool.args += e.delta ?? "";
        break;
      }
      case "TOOL_CALL_RESULT": {
        const tool = tools.get(e.toolCallId);
        if (!tool) break;
        const output = parse(e.content);
        const failed = !!output && typeof output === "object" && Object.keys(output).length === 1 && "outcome" in output;
        await tool.status?.edit(toolStatus(tool.name, failed ? "failed" : "done"));
        statusLines.delete(e.toolCallId);
        if (failed || tool.name === "render_ui") break; // fixed mode: AI layouts are not drawn in Slack
        // Agent card by tool name; bots fall back to the generic card.
        const card = flightCard(tool.name, output) ?? (isBot ? genericCard(tool.name, output, settings.limits?.maxTableRows ?? 10) : null);
        if (card) {
          const actions = flightActions(tool.name, output);
          if (actions.length) card.children.push(sendButtons(actions));
          await thread.post(card);
        }
        break;
      }
      case "CUSTOM":
        if (e.name === "approval_request") await ask(thread, e.value ?? {}, tools);
        break;
      case "RUN_ERROR":
        await thread.post("⚠️ Something went wrong. Please try again.");
        break;
    }
  }
}

// Runs one turn (new message or answer) for this Slack thread and renders it.
async function turn(thread: AnyThread, input: { message?: string; answer?: Answer; userId?: string }) {
  const threadId = `slack-${thread.id}`.replace(/[^A-Za-z0-9_-]/g, "-");
  const runId = crypto.randomUUID();
  if (ux.showThinking) await thread.startTyping("Working…").catch(() => {});

  if (isBot) {
    await render(thread, runBotAgUi({ threadId, runId, message: input.message ?? "", answer: input.answer }));
    return;
  }
  if (!routeCtx) throw new Error("Slack channel: no Eve route context yet");
  // Answers (button or typed text) resume the open question; anything else is a new message.
  await render(thread, await runAiTurn(routeCtx, {
    threadId, runId, uiMode: ux.ui, auth: slackAuth(input.userId),
    message: input.answer ? undefined : input.message ?? "",
    answer: input.answer,
  }));
}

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
      await open.edit(answeredCard({ prompt: open.prompt, details: open.details, answer: text, by: message.author.userId }));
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
      await open.edit(answeredCard({ prompt: open.prompt, details: open.details, answer: label, optionId, by: event.user.userId }));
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