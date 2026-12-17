# observability

Tracing settings. Code lives in agent/instrumentation (Eve needs it there).

- Exporter: OpenTelemetry over HTTP to SigNoz (agent/instrumentation/signoz.ts)
- Resource: service.name = OTEL_SERVICE_NAME (set per agent), service.namespace = the Coolify project, deployment.environment = DEPLOY_ENV (agent/instrumentation/otel.ts)
- Spans kept: invoke_agent, agent.step, agent.action, chat, execute_tool
- Env: OTEL_SERVICE_NAME, OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS

