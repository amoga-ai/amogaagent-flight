import { defineChannel, GET } from "eve/channels";
import { agentInfo, settings, welcome } from "../lib/agent-config.js";

export default defineChannel({
  routes: [
    GET("/info", async () =>
      Response.json({
        agent: agentInfo,
        welcome,
        ui: { defaultMode: settings.ui.mode },
      }),
    ),
  ],
});