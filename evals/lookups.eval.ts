// evals/lookups.eval.ts
import { defineEval } from "eve/evals";

export default [
  defineEval({
    description: "Flight status uses check_flight_status.",
    async test(t) {
      const turn = await t.send("What's the status of flight UA880?");
      turn.calledTool("check_flight_status");
      t.succeeded();
    },
  }),
  defineEval({
    description: "Baggage uses check_baggage_allowance.",
    async test(t) {
      const turn = await t.send("What's the baggage allowance on Air Canada economy?");
      turn.calledTool("check_baggage_allowance");
      t.succeeded();
    },
  }),
  defineEval({
    description: "Airport info uses get_airport_info.",
    async test(t) {
      const turn = await t.send("Tell me about JFK airport");
      turn.calledTool("get_airport_info");
      t.succeeded();
    },
  }),
  defineEval({
    description: "Missing flight number: agent asks instead of guessing.",
    async test(t) {
      await t.send("What's my flight status?");
      t.notCalledTool("check_flight_status");
      t.succeeded();
    },
  }),
];