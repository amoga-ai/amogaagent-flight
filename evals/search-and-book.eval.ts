// evals/search-and-book.eval.ts
import { defineEval } from "eve/evals";

export default defineEval({
  description: "Search flights, book one, approve, booking completes.",
  async test(t) {
    const search = await t.send("Find flights from Toronto to New York on 2026-12-20");
    search.calledTool("search_flights");

    let turn = await search.session.send("Book the cheapest flight for passenger Test User, window seat.");
    if (turn.interactions.length === 0) {
      turn = await turn.session.send("Yes, all details are correct. Go ahead.");
    }
    turn.session.requireInteraction({ toolName: "book_flight" });

    await turn.session.respondAll("approve");
    t.calledTool("book_flight");
    t.succeeded();
  },
});