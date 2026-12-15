// evals/book-deny.eval.ts
import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

export default defineEval({
  description: "Denying the approval does not complete a booking.",
  async test(t) {
    const search = await t.send("Find flights from Toronto to New York on 2026-12-20");
    let turn = await search.session.send("Book the cheapest flight for passenger Test User, aisle seat.");
    if (turn.interactions.length === 0) {
      turn = await turn.session.send("Yes, all details are correct. Go ahead.");
    }
    turn.session.requireInteraction({ toolName: "book_flight" });

    const denied = await turn.session.respondAll("deny");
    t.check(
      denied.toolCalls.filter((c) => c.name === "book_flight" && c.status === "completed").length,
      satisfies((n: number) => n === 0, "no completed booking after deny"),
    );
  },
});