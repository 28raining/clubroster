import PgBoss from "pg-boss";
import type { Database } from "../db/index.js";
import type { AppConfig } from "../config.js";
import type { EmailSender } from "./email.js";
import { dispatchAnnouncement, type AnnouncementJobQueue } from "../modules/comms/routes.js";

const ANNOUNCEMENT_JOB = "send-announcement";

export interface QueueRuntime extends AnnouncementJobQueue {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createQueueRuntime(deps: {
  db: Database;
  config: AppConfig;
  emailSender: EmailSender;
}): QueueRuntime {
  const { config } = deps;
  let boss: PgBoss | null = null;

  return {
    async start() {
      if (!config.ENABLE_QUEUE || config.NODE_ENV === "test") {
        return;
      }
      boss = new PgBoss(config.DATABASE_URL);
      boss.on("error", (err) => {
        console.error("[pg-boss] error:", err);
      });
      await boss.start();
      await boss.createQueue(ANNOUNCEMENT_JOB);
      await boss.work<{ announcementId: string }>(ANNOUNCEMENT_JOB, async (jobs) => {
        for (const job of jobs) {
          await dispatchAnnouncement(deps, job.data.announcementId);
        }
      });
    },

    async enqueueAnnouncement(announcementId: string) {
      if (boss) {
        await boss.send(ANNOUNCEMENT_JOB, { announcementId });
      } else {
        await dispatchAnnouncement(deps, announcementId);
      }
    },

    async stop() {
      if (boss) {
        await boss.stop();
        boss = null;
      }
    },
  };
}
