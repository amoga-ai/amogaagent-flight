import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";
import { models } from "./lib/agent-config.js";

const openrouter = createOpenAICompatible({
  name: "openrouter",
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env[models.apiKeyEnv ?? "OPENROUTER_API_KEY"],
  includeUsage: true,
});

export default defineAgent({
  model: openrouter(process.env[models.modelEnv ?? "AGENT_MODEL"] ?? models.model),
  modelContextWindowTokens: models.contextWindowTokens,
  modelOptions: {
    providerOptions: {
      openrouter: { parallel_tool_calls: models.options?.parallelToolCalls ?? false },
    },
  },
  experimental: {
    workflow: {
      world: "@workflow/world-postgres",
    },
  },
});