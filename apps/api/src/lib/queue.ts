import type { Database } from "../db/index.js";
import type { AppConfig } from "../config.js";
import type { EmailSender } from "./email.js";
import { dispatchAnnouncement, type AnnouncementJobQueue } from "../modules/comms/routes.js";

export interface QueueRuntime extends AnnouncementJobQueue {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createQueueRuntime(deps: {
  db: Database;
  config: AppConfig;
  emailSender: EmailSender;
}): QueueRuntime {
  return {
    async start() {
      // Edge-compatible immediate/async dispatch — no separate queue daemon required
    },

    async enqueueAnnouncement(announcementId: string) {
      await dispatchAnnouncement(deps, announcementId);
    },

    async stop() {
      // Nothing to tear down
    },
  };
}
