# Flow: Flight status

**Trigger:** "What's the status of flight UA880?"
**Goal:** user sees the current status

| Step | What happens | Tool | UI (fixed / AI) | Approval |
|---|---|---|---|---|
| 1 | Get status by flight number | check_flight_status | Generic Field/Value table / render_ui Fields | - |

**Rules:** ask for the flight number if missing.
**Tests:** evals/flight-status.md
