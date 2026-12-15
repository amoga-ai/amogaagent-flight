# adapter

How chats connect to this agent.

| Chat | Adapter | Endpoint |
|---|---|---|
| Eve web chat / amogaaichat | eve | Eve client (native) |
| AI SDK chats | ai-sdk | POST /chat-test/:threadId |
| Slack | Chat SDK (Slack) | agent/channels/slack.ts |
| Any chat (agent info) | http | GET /info |

