import { app } from "./app";
import { ChatRoom } from "./durable-objects/chat-room";
import type { Env } from "./types/env";
import { runScheduledTasks } from "./jobs/cron";
export { ChatRoom };

export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(runScheduledTasks(env));
  },
};
