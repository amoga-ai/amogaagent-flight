# Flow: Baggage allowance

**Trigger:** "What's the baggage allowance on Air Canada?"
**Goal:** user sees baggage rules

| Step | What happens | Tool | UI (fixed / AI) | Approval |
|---|---|---|---|---|
| 1 | Get allowance by airline / class | check_baggage_allowance | Generic Field/Value table / render_ui Fields | - |

**Rules:** ask for the airline if missing.
**Tests:** evals/baggage.md
