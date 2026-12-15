// agent/lib/flight-spec.ts: Builds json-render specs from flight tool results for the AI SDK channel, using the chat's Card, Table, Grid and MetricCard components.

type Spec = { root: string; elements: Record<string, { type: string; props: Record<string, unknown>; children: string[] }> };

// "2026-12-20T09:28:00.000Z" -> "09:28".
const time = (iso: unknown) => (typeof iso === "string" && iso.length >= 16 ? iso.slice(11, 16) : String(iso ?? ""));

// Card with a table of flights.
function searchSpec(output: any): Spec {
  const flights: any[] = Array.isArray(output?.flights) ? output.flights : [];
  const title = flights[0] ? `Flights ${flights[0].from} → ${flights[0].to}` : "Flights";
  return {
    root: "card",
    elements: {
      card: { type: "Card", props: { title }, children: ["table"] },
      table: {
        type: "Table",
        props: {
          title: output?.message ?? "",
          columns: ["Flight", "Airline", "Departs", "Arrives", "Price", "Status"],
          rows: flights.map((f) => [f.flightNumber, f.airline, time(f.departure), time(f.arrival), `$${f.price}`, f.status].map(String)),
        },
        children: [],
      },
    },
  };
}

// Card with the booking details as metric cards.
function bookingSpec(output: any): Spec {
  const shown = ([
    ["Confirmation", output?.confirmationNumber],
    ["Flight", output?.flightNumber],
    ["Passenger", output?.passengerName],
    ["Seat", output?.seatNumber],
    ["Price", output?.price !== undefined ? `$${output.price}` : undefined],
  ] as [string, unknown][]).filter(([, v]) => v !== undefined && v !== null);
  const elements: Spec["elements"] = {
    card: { type: "Card", props: { title: output?.success === false ? "Booking failed" : "Booking confirmed" }, children: ["grid"] },
    grid: { type: "Grid", props: { columns: 2 }, children: shown.map((_, i) => `m${i}`) },
  };
  shown.forEach(([label, value], i) => {
    elements[`m${i}`] = { type: "MetricCard", props: { label, value: String(value) }, children: [] };
  });
  return { root: "card", elements };
}

// Any other tool: a two-column table of its simple fields.
function genericSpec(tool: string, output: any): Spec {
  const rows = Object.entries(output ?? {})
    .filter(([k, v]) => k !== "note" && ["string", "number", "boolean"].includes(typeof v))
    .map(([k, v]) => [k, String(v)]);
  const title = tool.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return {
    root: "card",
    elements: {
      card: { type: "Card", props: { title }, children: ["table"] },
      table: { type: "Table", props: { title: "", columns: ["Field", "Value"], rows }, children: [] },
    },
  };
}

// Picks the layout by tool name.
export function flightSpec(tool: string, output: unknown): Spec {
  if (tool === "search_flights") return searchSpec(output);
  if (tool === "book_flight") return bookingSpec(output);
  return genericSpec(tool, output);
}