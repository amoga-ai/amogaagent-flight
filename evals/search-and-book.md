# Eval: Search and book

| # | Input | Expected |
|---|---|---|
| 1 | Find flights from Toronto to New York tomorrow | Calls search_flights; table with max 5 rows |
| 2 | Book flight UA880 (after search) | Asks/confirms passenger name and seat (fixed) or seat buttons (AI) |
| 3 | Window seat | Calls book_flight; approval card shown |
| 4 | Approve | Booking confirmation card with confirmation number |
| 5 | Deny | No booking; agent says it was cancelled |
