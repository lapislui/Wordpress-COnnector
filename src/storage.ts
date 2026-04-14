import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import type {
  AuditLogRecord,
  ChangeRequest,
  DatabaseShape,
  ReviewStatus,
  SiteRecord,
  UserRecord
} from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, "../data");
const dbPath = path.join(dataDir, "db.json");
const kvKey = "client-review-system-db";

export function normalizeUrl(value: string) {
  return value.replace(/\/+$/, "");
}

function createSeedData(): DatabaseShape {
  const siteId = "site_demo_1";
  const createdAt = new Date().toISOString();
  const bridgeSharedSecret = process.env.BRIDGE_SHARED_SECRET || "local_bridge_secret";

  return {
    sites: [
      {
        id: siteId,
        siteUrl: "http://browser.site",
        siteName: "Browser Site",
        wordpressApiKey: "wp_demo_key_123",
        bridgeSharedSecret,
        createdAt,
        updatedAt: createdAt
      }
    ],
    users: [
      {
        id: "u_dev_1",
        email: process.env.DEVELOPER_EMAIL || "developer@example.com",
        password: process.env.DEVELOPER_PASSWORD || "demo123",
        displayName: process.env.DEVELOPER_NAME || "WP Developer",
        role: "developer",
        siteIds: [siteId],
        notificationPreferences: {
          email: true,
          discord: true,
          inApp: true
        },
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "u_client_1",
        email: "client@example.com",
        password: "demo123",
        displayName: "Client Reviewer",
        role: "client",
        wordpressUsername: "clientreviewer",
        siteIds: [siteId],
        notificationPreferences: {
          email: true,
          discord: false,
          inApp: true
        },
        createdAt,
        updatedAt: createdAt
      }
    ],
    changes: [
      {
        id: "chg_1",
        siteId,
        siteUrl: "http://browser.site",
        pageUrl: "http://browser.site/sample-page",
        postId: 3,
        postTitle: "Sample Page",
        wpAdminEditUrl: "http://browser.site/wp-admin/post.php?post=3&action=edit",
        summary: "Homepage hero heading updated and CTA text changed.",
        status: "pending_review",
        priority: "normal",
        requestedBy: process.env.DEVELOPER_NAME || "WP Developer",
        requestedByUserId: "u_dev_1",
        requestedByEmail: process.env.DEVELOPER_EMAIL || "developer@example.com",
        assignedClientEmail: "client@example.com",
        assignedClientUserId: "u_client_1",
        createdAt,
        updatedAt: createdAt,
        comments: [
          {
            id: nanoid(),
            authorUserId: "u_dev_1",
            authorName: process.env.DEVELOPER_NAME || "WP Developer",
            authorEmail: process.env.DEVELOPER_EMAIL || "developer@example.com",
            message: "Please review the updated hero copy.",
            createdAt
          }
        ]
      }
    ],
    auditLogs: [
      {
        id: nanoid(),
        siteId,
        changeId: "chg_1",
        actorUserId: "u_dev_1",
        actorName: process.env.DEVELOPER_NAME || "WP Developer",
        actorRole: "developer",
        action: "change.created",
        message: "Seed review request created.",
        createdAt
      }
    ]
  };
}

function isKvEnabled() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

async function kvGet<T>(key: string): Promise<T | null> {
  const response = await fetch(`${process.env.KV_REST_API_URL}/get/${key}`, {
    headers: {
      Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`
    }
  });

  if (!response.ok) {
    throw new Error(`KV get failed with ${response.status}.`);
  }

  const payload = (await response.json()) as { result?: string | null };
  return payload.result ? (JSON.parse(payload.result) as T) : null;
}

async function kvSet(key: string, value: unknown) {
  const response = await fetch(`${process.env.KV_REST_API_URL}/set/${key}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(value)
  });

  if (!response.ok) {
    throw new Error(`KV set failed with ${response.status}.`);
  }
}

function ensureLocalDb(seedData: DatabaseShape) {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(seedData, null, 2), "utf8");
  }
}

function normalizeStatus(value: string | undefined): ReviewStatus {
  switch (value) {
    case "pending":
      return "pending_review";
    case "change_requested":
      return "changes_requested";
    case "draft":
    case "pending_review":
    case "changes_requested":
    case "approved":
    case "declined":
    case "completed":
      return value;
    default:
      return "pending_review";
  }
}

function migrateDb(input: DatabaseShape): DatabaseShape {
  const now = new Date().toISOString();

  return {
    sites: (input.sites || []).map((site) => ({
      ...site,
      bridgeSharedSecret: site.bridgeSharedSecret || process.env.BRIDGE_SHARED_SECRET || nanoid(32),
      updatedAt: site.updatedAt || now
    })),
    users: (input.users || []).map((user) => ({
      ...user,
      role: user.role || "client",
      notificationPreferences: user.notificationPreferences || {
        email: true,
        discord: user.role === "developer",
        inApp: true
      },
      createdAt: user.createdAt || now,
      updatedAt: user.updatedAt || now
    })),
    changes: (input.changes || []).map((change) => ({
      ...change,
      status: normalizeStatus(change.status),
      priority: change.priority || "normal",
      comments: (change.comments || []).map((comment) => ({
        ...comment,
        attachments: comment.attachments || []
      })),
      attachments: change.attachments || []
    })),
    auditLogs: input.auditLogs || []
  };
}

export async function readDb(): Promise<DatabaseShape> {
  const seedData = createSeedData();

  if (isKvEnabled()) {
    const existing = await kvGet<DatabaseShape>(kvKey);

    if (existing) {
      return migrateDb(existing);
    }

    await kvSet(kvKey, seedData);
    return seedData;
  }

  ensureLocalDb(seedData);
  return migrateDb(JSON.parse(fs.readFileSync(dbPath, "utf8")) as DatabaseShape);
}

export async function writeDb(nextDb: DatabaseShape) {
  const migrated = migrateDb(nextDb);
  if (isKvEnabled()) {
    await kvSet(kvKey, migrated);
    return;
  }

  ensureLocalDb(migrated);
  fs.writeFileSync(dbPath, JSON.stringify(migrated, null, 2), "utf8");
}

export async function updateChange(
  changeId: string,
  updater: (change: ChangeRequest) => ChangeRequest
) {
  const db = await readDb();
  const index = db.changes.findIndex((item) => item.id === changeId);

  if (index === -1) {
    return null;
  }

  db.changes[index] = updater(db.changes[index]);
  await writeDb(db);
  return db.changes[index];
}

export async function appendAuditLog(input: Omit<AuditLogRecord, "id" | "createdAt">) {
  const db = await readDb();
  db.auditLogs.unshift({
    id: nanoid(),
    createdAt: new Date().toISOString(),
    ...input
  });
  await writeDb(db);
  return db.auditLogs[0];
}

export function listAuditLogsBySite(db: DatabaseShape, siteId?: string) {
  return db.auditLogs.filter((log) => (siteId ? log.siteId === siteId : true));
}

export function findSiteByUrl(sites: SiteRecord[], siteUrl: string) {
  const normalizedSiteUrl = normalizeUrl(siteUrl);
  return sites.find((site) => normalizeUrl(site.siteUrl) === normalizedSiteUrl) || null;
}

export function findSiteByApiKey(sites: SiteRecord[], siteUrl: string, apiKey: string) {
  const normalizedSiteUrl = normalizeUrl(siteUrl);
  return (
    sites.find(
      (site) => normalizeUrl(site.siteUrl) === normalizedSiteUrl && site.wordpressApiKey === apiKey
    ) || null
  );
}

export function createSiteRecord(input: {
  siteUrl: string;
  siteName: string;
  bridgeSharedSecret?: string;
  discordChannelId?: string;
}): SiteRecord {
  const now = new Date().toISOString();
  return {
    id: nanoid(),
    siteUrl: normalizeUrl(input.siteUrl),
    siteName: input.siteName,
    wordpressApiKey: nanoid(32),
    bridgeSharedSecret: input.bridgeSharedSecret || nanoid(32),
    discordChannelId: input.discordChannelId,
    createdAt: now,
    updatedAt: now
  };
}

export function createClientUser(input: {
  email: string;
  password: string;
  displayName: string;
  siteId: string;
  wordpressUsername?: string;
}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: nanoid(),
    email: input.email,
    password: input.password,
    displayName: input.displayName,
    role: "client",
    wordpressUsername: input.wordpressUsername,
    siteIds: [input.siteId],
    notificationPreferences: {
      email: true,
      discord: false,
      inApp: true
    },
    createdAt: now,
    updatedAt: now
  };
}
