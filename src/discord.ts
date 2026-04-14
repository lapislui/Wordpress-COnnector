import crypto from "node:crypto";
import type { ChangeRequest } from "./types.js";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const CHANNEL_TYPE_GUILD_TEXT = 0;
const CHANNEL_TYPE_GUILD_FORUM = 15;
const CHANNEL_TYPE_PUBLIC_THREAD = 11;

type DiscordChannel = {
  id: string;
  guild_id?: string;
  type: number;
};

type DiscordThread = {
  id: string;
  name: string;
};

type DiscordEventPayload = {
  site: {
    name: string;
    url: string;
  };
  actor: {
    id?: number | string;
    username: string;
    displayName?: string;
  };
  event: {
    requestId: string;
    type: string;
    adminUrl: string;
    postId?: number | null;
    postTitle?: string;
    message?: string;
  };
};

function botHeaders() {
  return {
    Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
    "Content-Type": "application/json"
  };
}

function isDiscordConfigured() {
  return Boolean(
    process.env.DISCORD_BOT_TOKEN &&
      process.env.DISCORD_GUILD_ID &&
      process.env.DISCORD_FORUM_CHANNEL_ID
  );
}

async function discordFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${DISCORD_API_BASE}${path}`, {
    ...init,
    headers: {
      ...botHeaders(),
      ...(init?.headers || {})
    }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Discord API ${response.status}: ${body}`);
  }

  return (await response.json()) as T;
}

async function getReviewChannel() {
  const channel = await discordFetch<DiscordChannel>(
    `/channels/${process.env.DISCORD_FORUM_CHANNEL_ID}`,
    { method: "GET" }
  );

  if (channel.guild_id !== process.env.DISCORD_GUILD_ID) {
    throw new Error("Configured Discord channel does not belong to DISCORD_GUILD_ID.");
  }

  if (
    channel.type !== CHANNEL_TYPE_GUILD_FORUM &&
    channel.type !== CHANNEL_TYPE_GUILD_TEXT
  ) {
    throw new Error("Configured Discord channel must be a forum or text channel.");
  }

  return channel;
}

async function createThread(channel: DiscordChannel, name: string, content: string) {
  if (channel.type === CHANNEL_TYPE_GUILD_FORUM) {
    return discordFetch<DiscordThread>(`/channels/${channel.id}/threads`, {
      method: "POST",
      body: JSON.stringify({
        name: name.slice(0, 100),
        auto_archive_duration: 10080,
        message: {
          content
        }
      })
    });
  }

  const thread = await discordFetch<DiscordThread>(`/channels/${channel.id}/threads`, {
    method: "POST",
    body: JSON.stringify({
      name: name.slice(0, 100),
      auto_archive_duration: 10080,
      type: CHANNEL_TYPE_PUBLIC_THREAD
    })
  });

  await sendThreadMessage(thread.id, content);
  return thread;
}

export async function sendThreadMessage(threadId: string, content: string) {
  return discordFetch(`/channels/${threadId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content: content.slice(0, 2000) })
  });
}

function formatSummary(change: ChangeRequest) {
  return [
    `Site: ${change.siteUrl}`,
    `Post: ${change.postTitle}`,
    `Status: ${change.status}`,
    `Admin URL: ${change.wpAdminEditUrl}`,
    `Summary: ${change.summary}`,
    `Assigned Client: ${change.assignedClientEmail}`
  ].join("\n");
}

function formatEventSummary(payload: DiscordEventPayload) {
  return [
    `Site: ${payload.site.name} (${payload.site.url})`,
    `Action: ${payload.event.type}`,
    `Editor URL: ${payload.event.adminUrl}`,
    `WordPress User: ${payload.actor.username}`,
    `Post ID: ${payload.event.postId ?? "n/a"}`,
    `Message: ${payload.event.message || "n/a"}`
  ].join("\n");
}

export async function ensureDiscordThreadForChange(change: ChangeRequest) {
  if (!isDiscordConfigured()) {
    return null;
  }

  if (change.discordThreadId) {
    return change.discordThreadId;
  }

  const channel = await getReviewChannel();
  const thread = await createThread(
    channel,
    `${change.postTitle} :: ${change.id}`,
    formatSummary(change)
  );
  return thread.id;
}

export async function mirrorChangeCreated(change: ChangeRequest) {
  if (!isDiscordConfigured()) {
    return change;
  }

  const threadId = await ensureDiscordThreadForChange(change);
  if (!threadId) {
    return change;
  }

  return {
    ...change,
    discordThreadId: threadId
  };
}

export async function mirrorDecision(change: ChangeRequest, actorName: string) {
  if (!isDiscordConfigured() || !change.discordThreadId) {
    return;
  }

  await sendThreadMessage(
    change.discordThreadId,
    [`Decision: ${change.status}`, `By: ${actorName}`, `Post: ${change.postTitle}`].join("\n")
  );
}

export async function mirrorComment(change: ChangeRequest, actorName: string, message: string) {
  if (!isDiscordConfigured() || !change.discordThreadId) {
    return;
  }

  await sendThreadMessage(
    change.discordThreadId,
    [`Comment by ${actorName}`, `Post: ${change.postTitle}`, message].join("\n")
  );
}

export function verifyBridgeSignature(rawBody: string, signature?: string | null) {
  const sharedSecret = process.env.BRIDGE_SHARED_SECRET;

  if (!sharedSecret || !signature) {
    return false;
  }

  const expected = crypto.createHmac("sha256", sharedSecret).update(rawBody).digest("hex");
  if (expected.length !== signature.length) {
    return false;
  }

  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export async function mirrorWordPressEvent(payload: DiscordEventPayload, threadId?: string) {
  if (!isDiscordConfigured()) {
    return null;
  }

  let resolvedThreadId = threadId;
  if (!resolvedThreadId) {
    const channel = await getReviewChannel();
    const thread = await createThread(
      channel,
      `${payload.site.name} :: ${payload.event.postTitle || "Change"} :: ${payload.event.requestId}`,
      formatEventSummary(payload)
    );
    resolvedThreadId = thread.id;
  }

  await sendThreadMessage(
    resolvedThreadId,
    [
      `Action: ${payload.event.type}`,
      `User: ${payload.actor.username}`,
      `Admin URL: ${payload.event.adminUrl}`,
      `Comment: ${payload.event.message || "n/a"}`
    ].join("\n")
  );

  return resolvedThreadId;
}
