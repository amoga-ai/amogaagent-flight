# Flow: Airport info

**Trigger:** "Tell me about JFK airport"
**Goal:** user sees airport details

| Step | What happens | Tool | UI (fixed / AI) | Approval |
|---|---|---|---|---|
| 1 | Get airport details by code or name | get_airport_info | Generic Field/Value table / render_ui Fields | - |

**Rules:** accept code (JFK) or city name.
**Tests:** evals/airport-info.md
