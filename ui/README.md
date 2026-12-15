# ui

UI rendering for this agent. Code lives in agent/lib (Eve needs it there).

| Where | How it works | Code |
|---|---|---|
| Web chats, fixed mode | Preset json-render cards from tool results | agent/lib/flight-spec.ts |
| Web chats, AI mode | Agent calls render_ui with blocks from the catalog | agent/tools/render_ui.ts, agent/lib/ui-catalog.ts |
| Slack | Chat SDK cards per tool + approval card | agent/lib/cards.ts |

## Web fixed cards (flight-spec.ts)

| Tool | Card |
|---|---|
| search_flights | Flight table (Flight, Airline, Departs, Arrives, Price, Status) |
| book_flight | Booking card (metrics grid) |
| Other tools | Generic Field/Value table |

## Web AI UI blocks (ui-catalog.ts)

Text, Fields, Table, Metric, Buttons, inside a Card with a title.

## Slack cards (cards.ts)

| Tool | Card |
|---|---|
| search_flights | Flight list (airline, number, price, times, status) |
| book_flight | Booking confirmed (confirmation, flight, passenger, seat) |
| check_flight_status | Status (airline, route, times, terminal, gate) |
| get_airport_info | Airport (city, time zone, terminals, delay) or "not found" |
| check_baggage_allowance | Baggage (carry-on, checked, max weight, oversize fee) |
| book_flight approval | Confirm booking (flight, passenger, seat, price) |

## Mode switch

Set in each chat app's agent settings (ui.mode: "fixed" or "ai"), sent with every request. If a chat sends no mode, the AI SDK channel uses settings.json (ui.mode). The Eve web chat uses its own setting.

