# Guardrails

| Rule | Status |
|---|---|
| Only use flight data returned by the tools; never invent flights, prices or statuses | In instructions |
| Never book without the user's approval | Enforced (approval on book_flight) |
| Ask for missing details (route, date, flight number, airline) instead of guessing | In instructions |
| Don't share secrets, env values or internal errors with the user | In instructions |
| Stay on flight topics; politely decline unrelated requests | In instructions |

All rules are in agent/instructions.md. Checked by evals/guardrails.eval.ts.

