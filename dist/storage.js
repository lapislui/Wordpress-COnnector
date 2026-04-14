import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, "../data");
const dbPath = path.join(dataDir, "db.json");
const kvKey = "client-review-system-db";
export function normalizeUrl(value) {
    return value.replace(/\/+$/, "");
}
function createSeedData() {
    const siteId = "site_demo_1";
    const createdAt = new Date().toISOString();
    return {
        sites: [
            {
                id: siteId,
                siteUrl: "http://browser.site",
                siteName: "Browser Site",
                wordpressApiKey: "wp_demo_key_123",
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
                siteIds: [siteId]
            },
            {
                id: "u_client_1",
                email: "client@example.com",
                password: "demo123",
                displayName: "Client Reviewer",
                role: "client",
                siteIds: [siteId]
            }
        ],
        changes: [
            {
                id: "chg_1",
                siteUrl: "http://browser.site",
                pageUrl: "http://browser.site/sample-page",
                postId: 3,
                postTitle: "Sample Page",
                wpAdminEditUrl: "http://browser.site/wp-admin/post.php?post=3&action=edit",
                summary: "Homepage hero heading updated and CTA text changed.",
                status: "pending",
                requestedBy: process.env.DEVELOPER_NAME || "WP Developer",
                assignedClientEmail: "client@example.com",
                createdAt,
                updatedAt: createdAt,
                comments: [
                    {
                        id: nanoid(),
                        authorName: process.env.DEVELOPER_NAME || "WP Developer",
                        authorEmail: process.env.DEVELOPER_EMAIL || "developer@example.com",
                        message: "Please review the updated hero copy.",
                        createdAt
                    }
                ]
            }
        ]
    };
}
function isKvEnabled() {
    return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}
async function kvGet(key) {
    const response = await fetch(`${process.env.KV_REST_API_URL}/get/${key}`, {
        headers: {
            Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`
        }
    });
    if (!response.ok) {
        throw new Error(`KV get failed with ${response.status}.`);
    }
    const payload = (await response.json());
    return payload.result ? JSON.parse(payload.result) : null;
}
async function kvSet(key, value) {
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
function ensureLocalDb(seedData) {
    if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
    }
    if (!fs.existsSync(dbPath)) {
        fs.writeFileSync(dbPath, JSON.stringify(seedData, null, 2), "utf8");
    }
}
export async function readDb() {
    const seedData = createSeedData();
    if (isKvEnabled()) {
        const existing = await kvGet(kvKey);
        if (existing) {
            return existing;
        }
        await kvSet(kvKey, seedData);
        return seedData;
    }
    ensureLocalDb(seedData);
    return JSON.parse(fs.readFileSync(dbPath, "utf8"));
}
export async function writeDb(nextDb) {
    if (isKvEnabled()) {
        await kvSet(kvKey, nextDb);
        return;
    }
    ensureLocalDb(nextDb);
    fs.writeFileSync(dbPath, JSON.stringify(nextDb, null, 2), "utf8");
}
export async function updateChange(changeId, updater) {
    const db = await readDb();
    const index = db.changes.findIndex((item) => item.id === changeId);
    if (index === -1) {
        return null;
    }
    db.changes[index] = updater(db.changes[index]);
    await writeDb(db);
    return db.changes[index];
}
export function findSiteByUrl(sites, siteUrl) {
    const normalizedSiteUrl = normalizeUrl(siteUrl);
    return sites.find((site) => normalizeUrl(site.siteUrl) === normalizedSiteUrl) || null;
}
export function findSiteByApiKey(sites, siteUrl, apiKey) {
    const normalizedSiteUrl = normalizeUrl(siteUrl);
    return (sites.find((site) => normalizeUrl(site.siteUrl) === normalizedSiteUrl && site.wordpressApiKey === apiKey) || null);
}
export function createSiteRecord(input) {
    const now = new Date().toISOString();
    return {
        id: nanoid(),
        siteUrl: normalizeUrl(input.siteUrl),
        siteName: input.siteName,
        wordpressApiKey: nanoid(32),
        createdAt: now,
        updatedAt: now
    };
}
export function createClientUser(input) {
    return {
        id: nanoid(),
        email: input.email,
        password: input.password,
        displayName: input.displayName,
        role: "client",
        siteIds: [input.siteId]
    };
}
