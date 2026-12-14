// agent/instrumentation/signoz.ts: Sends agent spans to SigNoz using the standard OTEL_EXPORTER_OTLP_* env vars (same as other apps); drops workflow runtime spans. Off when no endpoint is set.
import { OTLPHttpProtoTraceExporter } from "@vercel/otel";
import { disableInstrumentation } from "eve/instrumentation";
import { otelIntegration } from "eve/instrumentation/otel";

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

// Turns "key1=value1,key2=value2" into a headers object.
function parseHeaders(raw: string | undefined) {
  const headers: Record<string, string> = {};
  for (const pair of (raw ?? "").split(",")) {
    const i = pair.indexOf("=");
    if (i > 0) headers[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  return headers;
}

// Agent span types to keep. Span names start with the type, for example "invoke_agent flight".
const AGENT_SPANS = new Set(["invoke_agent", "agent.step", "agent.action", "chat", "execute_tool"]);

export default endpoint
  ? otelIntegration({
      exportPolicy: {
        span: ({ name }) => ({ emit: AGENT_SPANS.has(name.split(" ")[0]) }),
      },
      traceExporter: new OTLPHttpProtoTraceExporter({
        url: `${endpoint.replace(/\/$/, "")}/v1/traces`,
        headers: parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
      }),
    })
  : disableInstrumentation();