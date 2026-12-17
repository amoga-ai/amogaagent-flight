# amogaagentcore — Eve agent template

Standard structure for Eve agents that run on their own (as an API on any channel) or natively inside amogaaichat.
Copy this template to build a new agent. Real agents built from it: amogaagent-flight (AI) and amogaagent-woo-sales (bot).

## What this agent does
The template ships no agent tools. Add tools in agent/tools, chat cards in agent/lib/agent-cards.ts, and bot flows in botflows/.

## Structure

| Path | Purpose |
|---|---|
| agent/ | Eve code (names fixed by Eve): instructions.md, tools/, channels/, instrumentation/, lib/, agent.ts |
| agent.json | Identity: name, type, version |
| settings.json | Defaults: UI mode, approvals, limits |
| models.json | Model, provider, pricing |
| welcome.json | Welcome screen and starter prompts |
| channels.json | Channels: Eve web, AI SDK (/chat-test), Slack, info (GET /info) |
| flows/ | Use case flows (one file per flow) |
| ui/ | UI rendering: web fixed cards, AI UI blocks, Slack cards |
| policies/ | Approvals, guardrails, limits |
| evals/ | Automated evals (eve eval). Run: pnpm eval |
| ontology/ | Entities and fields |
| api/, mcp/, skills/, memory/, knowledge/, files/ | Data sources and abilities |
| sub-agents/, plugins/ | Helper agents and agent plugins |
| adapter/ | How chats connect to this agent (eve, ai-sdk, Slack) |
| observability/ | Tracing settings (code in agent/instrumentation) |
| users/, groups/, logs/ | Settings only; live data in Postgres and SigNoz |
| tests/ | Tests |
| CHANGELOG.md | Version history |
| .env.example | Env names only |

## Run locally
1. pnpm install
2. Start your local Postgres for the workflow world, e.g. docker start agent-workflow-pg
3. Copy .env.example to .env.local and fill in the values
4. pnpm exec eve start --port 2004
5. Run evals: pnpm eval

## Channels
- Eve web chat: agent/channels/eve.ts
- AI SDK chats (useChat): POST /chat-test/:threadId and /chat-test/:threadId/answer (basic auth)
- Slack: agent/channels/slack.ts
- Info: GET /info returns agent.json, welcome.json and the default UI mode (public)
- AG-UI: POST /agui (basic auth) takes an AG-UI RunAgentInput and streams AG-UI events. On/off: settings.json agui.enabled. Approvals arrive as a CUSTOM approval_request event; resume with forwardedProps.answer { interactionId, optionId }.

## UI modes
- fixed: preset cards from tool results
- ai: the agent draws cards with the render_ui tool
The mode is set in each chat app's agent settings.

## Deploy
Coolify (Dockerfile), with Postgres workflow world and SigNoz tracing. Env names are in .env.example; values only in Coolify.

## New agent from this boilerplate
1. Copy this repo and rename it (eve-<agent-name>).
2. Update agent.json, package.json name, models.json, welcome.json.
3. Replace agent/instructions.md and agent/tools/ with your agent's prompt and tools.
4. Write flows/, ui/, policies/, evals/ and ontology/ for your agent.
5. Update CHANGELOG.md.


