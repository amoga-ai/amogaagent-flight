# api

External API connections the agent uses.

| Data | Source | Code |
|---|---|---|
| Flights, status, baggage, airports | Mock data (no real API yet) | agent/lib/flights.ts |

To use a real flight API: add the client in agent/lib, list it here, and add its env names to .env.example.
