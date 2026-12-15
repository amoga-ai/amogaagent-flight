// agent/tools/render_ui.ts: in AI UI mode, the model calls this to show results as UI blocks; returns a json-render spec for the chat to draw.
import { defineTool } from "eve/tools";
import { toJsonRenderSpec, uiSchema } from "../lib/ui-catalog.js";

export default defineTool({
  description:
    "Show results to the user as a UI card. Use only when the client context says 'UI mode: ai'. " +
    "Pick blocks that fit the data: Table for lists, Fields for details of one item, Metric for one key number, " +
    "Text for a short note, Buttons for next steps (each button's message is sent back to you when clicked).",
  inputSchema: uiSchema,
  async execute(input) {
    return { spec: toJsonRenderSpec(input), note: "The user sees this card. Do not repeat its contents." };
  },
});