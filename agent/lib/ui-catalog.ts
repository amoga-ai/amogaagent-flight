// agent/lib/ui-catalog.ts: UI blocks the AI may use in AI UI mode (checked with zod), and a converter to a json-render spec.
import { z } from "zod";

// One block inside the card. Buttons send their message back to the agent when clicked.
export const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Text"), text: z.string() }),
  z.object({ type: z.literal("Fields"), items: z.array(z.object({ label: z.string(), value: z.string() })) }),
  z.object({ type: z.literal("Table"), columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  z.object({ type: z.literal("Metric"), label: z.string(), value: z.string() }),
  z.object({ type: z.literal("Buttons"), items: z.array(z.object({ label: z.string(), message: z.string() })) }),
]);

export const uiSchema = z.object({
  title: z.string().describe("Card heading"),
  blocks: z.array(blockSchema).min(1).describe("Blocks shown in the card, top to bottom"),
});

export type UiInput = z.infer<typeof uiSchema>;

// Turns { title, blocks } into a json-render spec: a Card root with one element per block.
export function toJsonRenderSpec(ui: UiInput) {
  const elements: Record<string, { type: string; props: Record<string, unknown>; children: string[] }> = {};
  const children = ui.blocks.map((block, i) => {
    const id = `b${i}`;
    const { type, ...props } = block;
    elements[id] = { type, props, children: [] };
    return id;
  });
  elements.card = { type: "Card", props: { title: ui.title }, children };
  return { root: "card", elements };
}