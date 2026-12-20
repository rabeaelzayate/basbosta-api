import { app } from "./app";
import { ChatRoom } from "./durable-objects/chat-room";
import type { Env } from "./types/env";
export { ChatRoom };

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    // Scheduled cleanup is added alongside its idempotent D1 job migration.
    void env;
  },
};
