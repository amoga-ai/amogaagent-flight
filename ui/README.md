# ui

UI rendering for this agent. Code lives in agent/lib (Eve needs it there).

| Where | How it works | Code |
|---|---|---|
| Web chats, fixed mode | Preset cards from tool results | Each agent's own (e.g. flight-spec.ts in amogaagent-flight) |
| Web chats, AI mode | Agent calls render_ui with blocks from the catalog | agent/tools/render_ui.ts, agent/lib/ui-catalog.ts |
| Slack | Chat SDK cards per tool + approval card | agent/lib/cards.ts |

## Web fixed cards

Each agent provides its own fixed web cards. The template has none. See amogaagent-flight (flight-spec.ts) for an example.

## Web AI UI blocks (ui-catalog.ts)

Text, Fields, Table, Metric, Buttons, inside a Card with a title.

## Slack cards (cards.ts)

Chat channel cards (Slack, Telegram) come from agent/lib/agent-cards.ts: toolCard, approvalDetails and toolActions. The template ships them empty, so bots fall back to the generic card and AI agents show only tool status and text.

## Mode switch

Set in each chat app's agent settings (ui.mode: "fixed" or "ai"), sent with every request. If a chat sends no mode, the AI SDK channel uses settings.json (ui.mode). The Eve web chat uses its own setting.

