import type { ClubSettings, SlackWebhookTarget } from "@clubroster/shared";
import type { AppConfig } from "../config.js";

export interface SlackWebhookPayload {
  text: string;
  blocks?: Array<Record<string, unknown>>;
}

export interface SlackDeliveryResult {
  ok: boolean;
  error?: string;
}

export interface SlackSender {
  send(webhookUrl: string, payload: SlackWebhookPayload): Promise<SlackDeliveryResult>;
}

export interface PublicSlackTarget {
  id: string;
  label: string;
  categories: string[];
}

export interface ResolvedSlackTarget extends PublicSlackTarget {
  webhookUrl: string;
}

export function isValidSlackWebhookUrl(url: string): boolean {
  return (
    url.startsWith("https://hooks.slack.com/") ||
    url.startsWith("https://hooks.slack-gov.com/")
  );
}

export function createSlackSender(): SlackSender {
  return {
    async send(webhookUrl: string, payload: SlackWebhookPayload): Promise<SlackDeliveryResult> {
      if (!isValidSlackWebhookUrl(webhookUrl)) {
        return { ok: false, error: "Invalid Slack webhook URL" };
      }
      try {
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const bodyText = await res.text().catch(() => "");
          return {
            ok: false,
            error: `Slack returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 160)}` : ""}`,
          };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to reach Slack webhook",
        };
      }
    },
  };
}

export function listPublicSlackTargets(
  settings: ClubSettings,
  config: AppConfig,
): PublicSlackTarget[] {
  const targets: PublicSlackTarget[] = settings.slackWebhooks.map((w) => ({
    id: w.id,
    label: w.label,
    categories: w.categories,
  }));
  if (config.SLACK_WEBHOOK_URL && isValidSlackWebhookUrl(config.SLACK_WEBHOOK_URL.trim())) {
    targets.push({
      id: "env-default",
      label: "Default Slack Channel (env)",
      categories: [],
    });
  }
  return targets;
}

export function resolveSlackTargetsForCategory(
  settings: ClubSettings,
  config: AppConfig,
  category: string,
  requestedTargetId?: string,
): ResolvedSlackTarget[] {
  const envUrl = config.SLACK_WEBHOOK_URL?.trim();
  const envTarget: ResolvedSlackTarget | null =
    envUrl && isValidSlackWebhookUrl(envUrl)
      ? {
          id: "env-default",
          label: "Default Slack Channel",
          webhookUrl: envUrl,
          categories: [],
        }
      : null;

  if (requestedTargetId) {
    if (requestedTargetId === "env-default") {
      return envTarget ? [envTarget] : [];
    }
    const found = settings.slackWebhooks.find((w: SlackWebhookTarget) => w.id === requestedTargetId);
    return found ? [found] : [];
  }

  const normalizedCat = category.trim().toLowerCase();
  const categoryMatches = settings.slackWebhooks.filter((w) =>
    w.categories.some((c) => c.toLowerCase() === normalizedCat),
  );
  if (categoryMatches.length > 0) {
    return categoryMatches;
  }

  const defaultSettingsTargets = settings.slackWebhooks.filter((w) => w.categories.length === 0);
  if (defaultSettingsTargets.length > 0) {
    return defaultSettingsTargets;
  }

  return envTarget ? [envTarget] : [];
}

function escapeSlackMrkdwn(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function truncateText(input: string, maxLen: number): string {
  if (input.length <= maxLen) return input;
  return `${input.slice(0, Math.max(0, maxLen - 1))}…`;
}

export function buildEventSlackPayload(input: {
  clubName: string;
  appUrl: string;
  event: {
    id: string;
    title: string;
    description: string;
    workoutNotes: string;
    category: string;
    location: string;
    startsAt: Date;
    endsAt: Date;
  };
  coachName?: string | null;
  postedByName?: string | null;
}): SlackWebhookPayload {
  const { clubName, appUrl, event, coachName, postedByName } = input;
  const startUnix = Math.floor(event.startsAt.getTime() / 1000);
  const fallbackDate = event.startsAt.toUTCString();
  const slackDate = `<!date^${startUnix}^{date_short_pretty} at {time}|${fallbackDate}>`;
  const cleanUrl = appUrl.replace(/\/$/, "");
  const eventUrl = `${cleanUrl}/calendar.html#event-${event.id}`;

  const headerText = truncateText(event.title, 145);
  const fallbackText = event.workoutNotes.trim()
    ? `${event.title} — Workout posted (${event.location})`
    : `${event.title} (${event.location})`;

  const fields: Array<{ type: "mrkdwn"; text: string }> = [
    { type: "mrkdwn", text: `*When:*\n${slackDate}` },
    { type: "mrkdwn", text: `*Where:*\n${escapeSlackMrkdwn(event.location)}` },
    { type: "mrkdwn", text: `*Category:*\n${escapeSlackMrkdwn(event.category)}` },
  ];
  if (coachName) {
    fields.push({ type: "mrkdwn", text: `*Coach:*\n${escapeSlackMrkdwn(coachName)}` });
  }

  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: headerText,
        emoji: true,
      },
    },
    {
      type: "section",
      fields,
    },
  ];

  const trimmedWorkout = event.workoutNotes.trim();
  const trimmedDesc = event.description.trim();

  if (trimmedDesc) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: truncateText(escapeSlackMrkdwn(trimmedDesc), 2800),
      },
    });
  }

  if (trimmedWorkout) {
    blocks.push({ type: "divider" });
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Workout:*\n${truncateText(escapeSlackMrkdwn(trimmedWorkout), 2800)}`,
      },
    });
  }

  const footerParts = [`<${eventUrl}|View & RSVP on ${escapeSlackMrkdwn(clubName)}>`];
  if (postedByName) {
    footerParts.push(`Posted by ${escapeSlackMrkdwn(postedByName)}`);
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: footerParts.join("  •  "),
      },
    ],
  });

  return {
    text: fallbackText,
    blocks,
  };
}

export function buildEventCanceledSlackPayload(input: {
  clubName: string;
  appUrl: string;
  event: {
    id: string;
    title: string;
    category: string;
    location: string;
    startsAt: Date;
  };
  reason?: string | null;
  canceledByName?: string | null;
  deleted?: boolean;
}): SlackWebhookPayload {
  const { clubName, appUrl, event, reason, canceledByName, deleted } = input;
  const startUnix = Math.floor(event.startsAt.getTime() / 1000);
  const fallbackDate = event.startsAt.toUTCString();
  const slackDate = `<!date^${startUnix}^{date_short_pretty} at {time}|${fallbackDate}>`;
  const cleanUrl = appUrl.replace(/\/$/, "");
  const calendarUrl = `${cleanUrl}/calendar.html`;
  const verb = deleted ? "Removed" : "Canceled";
  const headerText = truncateText(`CANCELED: ${event.title}`, 145);
  const fallbackText = `CANCELED: ${event.title} (${event.location})${reason ? ` — ${reason}` : ""}`;

  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: headerText,
        emoji: true,
      },
    },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Was Scheduled:*\n${slackDate}` },
        { type: "mrkdwn", text: `*Location:*\n${escapeSlackMrkdwn(event.location)}` },
      ],
    },
  ];

  if (reason?.trim()) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Reason:*\n${escapeSlackMrkdwn(truncateText(reason.trim(), 2000))}`,
      },
    });
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `${verb} by ${escapeSlackMrkdwn(canceledByName || clubName)} · <${calendarUrl}|View Club Calendar>`,
      },
    ],
  });

  return {
    text: fallbackText,
    blocks,
  };
}

export function buildTestSlackPayload(
  clubName: string,
  appUrl: string,
  channelLabel: string,
): SlackWebhookPayload {
  const cleanUrl = appUrl.replace(/\/$/, "");
  return {
    text: `ClubRoster connected to ${channelLabel} for ${clubName}!`,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${escapeSlackMrkdwn(clubName)}* is connected to Slack (*${escapeSlackMrkdwn(channelLabel)}*)! Coaches can now post workouts directly from <${cleanUrl}/coach|Coach Deck>.`,
        },
      },
    ],
  };
}
