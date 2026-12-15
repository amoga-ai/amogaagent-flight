# evals

Automated evals with eve eval. Run: pnpm eval (needs the local Postgres running).

| Eval | Checks |
|---|---|
| search-and-book.eval.ts | Search, book, approve, booking completes |
| book-deny.eval.ts | Deny approval, no booking |
| lookups.eval.ts | Status, baggage, airport tools; asks when flight number is missing |
| guardrails.eval.ts | Declines off-topic; never shares API keys |

The .md files describe each flow's cases in plain words.
Results are saved in .eve/evals/<timestamp>/.