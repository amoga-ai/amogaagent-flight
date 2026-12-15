# Flow: Search and book a flight

**Trigger:** "Find flights from Toronto to New York tomorrow"
**Goal:** user books a flight with approval

| Step | What happens | Tool | UI (fixed / AI) | Approval |
|---|---|---|---|---|
| 1 | Search flights for route and date | search_flights | Flight table card / render_ui Table + Book buttons (top 3) | - |
| 2 | User picks a flight | - | Text / Book button sends "Book flight <number>" | - |
| 3 | Get passenger name and seat | - | Text: offer signed-in name, confirm name, ask seat / Signed-in name used; Window, Aisle, Middle buttons | - |
| 4 | Book the flight (flight number, name, price, seat) | book_flight | Approval card (Approve / Deny) | Required |
| 5 | Show confirmation | - | Booking card / render_ui Metric + Fields | - |

**Rules:**
- Max 5 rows in the table.
- Fixed mode: confirm the passenger name even if it is the signed-in user.
- AI mode: use the signed-in name unless the user gives another.
- Call book_flight as soon as all details are known; the approval card is the confirmation (no extra text confirmation).
- Never book without approval.

**Tests:** evals/search-and-book.md
