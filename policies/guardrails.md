# Guardrails

| Rule | Status |
|---|---|
| Only use data returned by the tools; never invent numbers, names or statuses | In instructions |
| Never run an approval-required tool without the user's approval | Enforced (settings.json approvals) |
| Ask for missing details instead of guessing | In instructions |
| Don't share secrets, env values or internal errors with the user | In instructions |
| Stay on the agent's topics; politely decline unrelated requests | In instructions |

All rules are in agent/instructions.md. Add an eval for them in evals/.