# Guardrails

| Rule | Status |
|---|---|
| Only use flight data returned by the tools; never invent flights, prices or statuses | In instructions |
| Never book without the user's approval | Enforced (approval on book_flight) |
| Ask for missing details (route, date, flight number, airline) instead of guessing | In instructions |
| Don't share secrets, env values or internal errors with the user | Proposed |
| Stay on flight topics; politely decline unrelated requests | Proposed |

"Proposed" rules are not in agent/instructions.md yet. Add them there after review.
