import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import { z } from "zod";
import { loginUser, verifyToken } from "./auth.js";
import { mirrorChangeCreated, mirrorComment, mirrorDecision, mirrorWordPressEvent, verifyBridgeSignature } from "./discord.js";
import { createClientUser, createSiteRecord, findSiteByApiKey, findSiteByUrl, normalizeUrl, readDb, updateChange, writeDb } from "./storage.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, "../public");
export const app = express();
app.use(cors());
app.use(express.json({
    verify: (req, _res, buf) => {
        req.rawBody = buf.toString("utf8");
    }
}));
app.use(express.static(publicDir));
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
        res.status(401).json({ error: "Missing bearer token." });
        return;
    }
    try {
        const token = authHeader.replace("Bearer ", "");
        const user = verifyToken(token);
        req.user = user;
        next();
    }
    catch {
        res.status(401).json({ error: "Invalid token." });
    }
}
function developerOnly(req, res) {
    if (req.user?.role !== "developer") {
        res.status(403).json({ error: "Developer access required." });
        return false;
    }
    return true;
}
app.get("/health", (_req, res) => {
    res.json({ ok: true });
});
app.post("/auth/login", async (req, res) => {
    const result = await loginUser(req.body);
    if (!result) {
        res.status(401).json({ error: "Invalid email, password, or site." });
        return;
    }
    res.json(result);
});
app.get("/changes", authMiddleware, async (req, res) => {
    const user = req.user;
    const siteUrl = req.query.siteUrl?.toString();
    const pageUrl = req.query.pageUrl?.toString();
    const db = await readDb();
    const changes = db.changes.filter((item) => {
        const site = findSiteByUrl(db.sites, item.siteUrl);
        const siteMatch = siteUrl ? normalizeUrl(item.siteUrl) === normalizeUrl(siteUrl) : true;
        const pageMatch = pageUrl ? normalizeUrl(item.pageUrl) === normalizeUrl(pageUrl) : true;
        const accessMatch = user.role === "developer" ||
            item.assignedClientEmail === user.email ||
            (site ? user.siteIds.includes(site.id) : false);
        return siteMatch && pageMatch && accessMatch;
    });
    res.json({ changes });
});
const createChangeSchema = z.object({
    siteUrl: z.string().url(),
    pageUrl: z.string().url(),
    postId: z.number().int().positive(),
    postTitle: z.string().min(1),
    summary: z.string().min(1),
    assignedClientEmail: z.string().email()
});
app.post("/changes", authMiddleware, async (req, res) => {
    const authReq = req;
    if (!developerOnly(authReq, res)) {
        return;
    }
    const payload = createChangeSchema.parse(req.body);
    payload.siteUrl = normalizeUrl(payload.siteUrl);
    payload.pageUrl = normalizeUrl(payload.pageUrl);
    const db = await readDb();
    const site = findSiteByUrl(db.sites, payload.siteUrl);
    if (!site || !authReq.user?.siteIds.includes(site.id)) {
        res.status(404).json({ error: "Site not found for this developer." });
        return;
    }
    const assignedClient = db.users.find((user) => user.role === "client" &&
        user.email === payload.assignedClientEmail &&
        user.siteIds.includes(site.id));
    if (!assignedClient) {
        res.status(404).json({ error: "Assigned client does not exist for this site." });
        return;
    }
    const change = {
        id: nanoid(),
        siteUrl: payload.siteUrl,
        pageUrl: payload.pageUrl,
        postId: payload.postId,
        postTitle: payload.postTitle,
        wpAdminEditUrl: `${payload.siteUrl}/wp-admin/post.php?post=${payload.postId}&action=edit`,
        summary: payload.summary,
        status: "pending",
        requestedBy: authReq.user.displayName,
        assignedClientEmail: payload.assignedClientEmail,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        comments: []
    };
    const mirroredChange = await mirrorChangeCreated(change);
    db.changes.unshift(mirroredChange);
    await writeDb(db);
    res.status(201).json({ change: mirroredChange });
});
const decisionSchema = z.object({
    decision: z.enum(["approved", "declined"])
});
app.post("/changes/:changeId/decision", authMiddleware, async (req, res) => {
    const user = req.user;
    const payload = decisionSchema.parse(req.body);
    try {
        const updated = await updateChange(String(req.params.changeId), (change) => {
            const allowed = user.role === "developer" || change.assignedClientEmail === user.email;
            if (!allowed) {
                throw new Error("forbidden");
            }
            return {
                ...change,
                siteUrl: normalizeUrl(change.siteUrl),
                pageUrl: normalizeUrl(change.pageUrl),
                status: payload.decision,
                updatedAt: new Date().toISOString()
            };
        });
        if (!updated) {
            res.status(404).json({ error: "Change request not found." });
            return;
        }
        await mirrorDecision(updated, user.displayName);
        res.json({ change: updated });
    }
    catch {
        res.status(403).json({ error: "You cannot update this change request." });
    }
});
const commentSchema = z.object({
    message: z.string().min(1)
});
app.post("/changes/:changeId/comments", authMiddleware, async (req, res) => {
    const user = req.user;
    const payload = commentSchema.parse(req.body);
    try {
        const updated = await updateChange(String(req.params.changeId), (change) => {
            const allowed = user.role === "developer" || change.assignedClientEmail === user.email;
            if (!allowed) {
                throw new Error("forbidden");
            }
            return {
                ...change,
                siteUrl: normalizeUrl(change.siteUrl),
                pageUrl: normalizeUrl(change.pageUrl),
                updatedAt: new Date().toISOString(),
                comments: [
                    ...change.comments,
                    {
                        id: nanoid(),
                        authorName: user.displayName,
                        authorEmail: user.email,
                        message: payload.message,
                        createdAt: new Date().toISOString()
                    }
                ]
            };
        });
        if (!updated) {
            res.status(404).json({ error: "Change request not found." });
            return;
        }
        await mirrorComment(updated, user.displayName, payload.message);
        res.status(201).json({ change: updated });
    }
    catch {
        res.status(403).json({ error: "You cannot comment on this change request." });
    }
});
const createElementFeedbackSchema = z.object({
    siteUrl: z.string().url(),
    pageUrl: z.string().url(),
    postId: z.number().int().nonnegative().default(0),
    postTitle: z.string().min(1),
    selector: z.string().min(1),
    textPreview: z.string().min(1),
    elementTag: z.string().min(1),
    pageTitle: z.string().min(1),
    feedbackType: z.enum(["approved", "declined", "change_requested"]),
    message: z.string().min(1)
});
app.post("/feedback/element", authMiddleware, async (req, res) => {
    const authReq = req;
    const payload = createElementFeedbackSchema.parse(req.body);
    payload.siteUrl = normalizeUrl(payload.siteUrl);
    payload.pageUrl = normalizeUrl(payload.pageUrl);
    const db = await readDb();
    const site = findSiteByUrl(db.sites, payload.siteUrl);
    if (!site || !authReq.user?.siteIds.includes(site.id)) {
        res.status(404).json({ error: "Site not found for this account." });
        return;
    }
    const wpAdminEditUrl = payload.postId > 0
        ? `${payload.siteUrl}/wp-admin/post.php?post=${payload.postId}&action=edit`
        : `${payload.siteUrl}/wp-admin/`;
    const status = payload.feedbackType === "approved"
        ? "approved"
        : payload.feedbackType === "declined"
            ? "declined"
            : "pending";
    const change = {
        id: nanoid(),
        siteUrl: payload.siteUrl,
        pageUrl: payload.pageUrl,
        postId: payload.postId,
        postTitle: payload.postTitle,
        wpAdminEditUrl,
        summary: payload.message,
        status,
        requestedBy: authReq.user.displayName,
        assignedClientEmail: authReq.user.email,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        comments: [
            {
                id: nanoid(),
                authorName: authReq.user.displayName,
                authorEmail: authReq.user.email,
                message: payload.message,
                createdAt: new Date().toISOString()
            }
        ],
        elementFeedback: {
            selector: payload.selector,
            textPreview: payload.textPreview,
            elementTag: payload.elementTag,
            pageTitle: payload.pageTitle,
            feedbackType: payload.feedbackType
        }
    };
    const mirroredChange = await mirrorChangeCreated(change);
    db.changes.unshift(mirroredChange);
    await writeDb(db);
    res.status(201).json({ change: mirroredChange });
});
const registerSiteSchema = z.object({
    siteUrl: z.string().url(),
    siteName: z.string().min(1),
    clientEmail: z.string().email(),
    clientPassword: z.string().min(6),
    clientName: z.string().min(1)
});
app.post("/developer/sites", authMiddleware, async (req, res) => {
    const authReq = req;
    if (!developerOnly(authReq, res)) {
        return;
    }
    const payload = registerSiteSchema.parse(req.body);
    payload.siteUrl = normalizeUrl(payload.siteUrl);
    const db = await readDb();
    let site = findSiteByUrl(db.sites, payload.siteUrl);
    if (!site) {
        site = createSiteRecord({
            siteUrl: payload.siteUrl,
            siteName: payload.siteName
        });
        db.sites.push(site);
    }
    if (!authReq.user.siteIds.includes(site.id)) {
        const developer = db.users.find((user) => user.id === authReq.user.sub);
        if (developer) {
            developer.siteIds = [...new Set([...developer.siteIds, site.id])];
        }
    }
    const existingClient = db.users.find((user) => user.role === "client" &&
        user.email === payload.clientEmail &&
        user.siteIds.includes(site.id));
    if (existingClient) {
        existingClient.password = payload.clientPassword;
        existingClient.displayName = payload.clientName;
    }
    else {
        db.users.push(createClientUser({
            email: payload.clientEmail,
            password: payload.clientPassword,
            displayName: payload.clientName,
            siteId: site.id
        }));
    }
    site.updatedAt = new Date().toISOString();
    await writeDb(db);
    res.status(201).json({
        site: {
            id: site.id,
            siteUrl: site.siteUrl,
            siteName: site.siteName,
            wordpressApiKey: site.wordpressApiKey
        },
        client: {
            email: payload.clientEmail,
            password: payload.clientPassword,
            displayName: payload.clientName
        }
    });
});
app.get("/developer/sites", authMiddleware, async (req, res) => {
    const authReq = req;
    if (!developerOnly(authReq, res)) {
        return;
    }
    const db = await readDb();
    const sites = db.sites
        .filter((site) => authReq.user.siteIds.includes(site.id))
        .map((site) => ({
        ...site,
        changeStats: {
            total: db.changes.filter((change) => change.siteUrl === site.siteUrl).length,
            pending: db.changes.filter((change) => change.siteUrl === site.siteUrl && change.status === "pending").length,
            approved: db.changes.filter((change) => change.siteUrl === site.siteUrl && change.status === "approved").length,
            declined: db.changes.filter((change) => change.siteUrl === site.siteUrl && change.status === "declined").length
        },
        recentChanges: db.changes
            .filter((change) => change.siteUrl === site.siteUrl)
            .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
            .slice(0, 5)
            .map((change) => ({
            id: change.id,
            postTitle: change.postTitle,
            pageUrl: change.pageUrl,
            status: change.status,
            updatedAt: change.updatedAt,
            assignedClientEmail: change.assignedClientEmail,
            summary: change.summary
        })),
        clients: db.users
            .filter((user) => user.role === "client" && user.siteIds.includes(site.id))
            .map((user) => ({
            email: user.email,
            displayName: user.displayName
        }))
    }));
    res.json({ sites });
});
app.get("/wordpress/changes", async (req, res) => {
    const siteUrl = req.query.siteUrl?.toString();
    const apiKey = req.headers["x-site-key"]?.toString();
    if (!siteUrl || !apiKey) {
        res.status(400).json({ error: "siteUrl and x-site-key are required." });
        return;
    }
    const db = await readDb();
    const site = findSiteByApiKey(db.sites, siteUrl, apiKey);
    if (!site) {
        res.status(401).json({ error: "Invalid WordPress site credentials." });
        return;
    }
    const normalizedSiteUrl = normalizeUrl(siteUrl);
    const changes = db.changes.filter((item) => normalizeUrl(item.siteUrl) === normalizedSiteUrl);
    res.json({ changes });
});
const wordpressEventSchema = z.object({
    site: z.object({
        name: z.string().min(1),
        url: z.string().url()
    }),
    actor: z.object({
        id: z.union([z.number(), z.string()]).optional(),
        username: z.string().min(1),
        displayName: z.string().optional()
    }),
    event: z.object({
        requestId: z.string().min(1),
        type: z.string().min(1),
        adminUrl: z.string().url(),
        postId: z.number().int().nullable().optional(),
        postTitle: z.string().optional(),
        message: z.string().optional()
    })
});
app.post("/api/events", async (req, res) => {
    const signature = req.header("x-dcb-signature");
    const rawBody = req.rawBody || JSON.stringify(req.body);
    if (!verifyBridgeSignature(rawBody, signature)) {
        res.status(401).json({ error: "Invalid signature." });
        return;
    }
    const payload = wordpressEventSchema.parse(req.body);
    const db = await readDb();
    const normalizedSiteUrl = normalizeUrl(payload.site.url);
    const existingIndex = db.changes.findIndex((item) => item.externalRequestId === payload.event.requestId);
    const status = payload.event.type === "approve"
        ? "approved"
        : payload.event.type === "decline"
            ? "declined"
            : "pending";
    const baseChange = existingIndex >= 0
        ? {
            ...db.changes[existingIndex],
            status,
            updatedAt: new Date().toISOString(),
            summary: payload.event.message || db.changes[existingIndex].summary,
            comments: payload.event.message
                ? [
                    ...db.changes[existingIndex].comments,
                    {
                        id: nanoid(),
                        authorName: payload.actor.displayName || payload.actor.username,
                        authorEmail: `${payload.actor.username}@wordpress.local`,
                        message: payload.event.message,
                        createdAt: new Date().toISOString()
                    }
                ]
                : db.changes[existingIndex].comments
        }
        : {
            id: nanoid(),
            externalRequestId: payload.event.requestId,
            siteUrl: normalizedSiteUrl,
            pageUrl: normalizedSiteUrl,
            postId: payload.event.postId || 0,
            postTitle: payload.event.postTitle || "WordPress Change",
            wpAdminEditUrl: payload.event.adminUrl,
            summary: payload.event.message || payload.event.type,
            status,
            requestedBy: payload.actor.displayName || payload.actor.username,
            assignedClientEmail: `${payload.actor.username}@wordpress.local`,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            comments: payload.event.message
                ? [
                    {
                        id: nanoid(),
                        authorName: payload.actor.displayName || payload.actor.username,
                        authorEmail: `${payload.actor.username}@wordpress.local`,
                        message: payload.event.message,
                        createdAt: new Date().toISOString()
                    }
                ]
                : []
        };
    const discordThreadId = await mirrorWordPressEvent(payload, baseChange.discordThreadId);
    const nextChange = {
        ...baseChange,
        discordThreadId: discordThreadId || baseChange.discordThreadId
    };
    if (!nextChange.externalRequestId) {
        nextChange.externalRequestId = payload.event.requestId;
    }
    if (existingIndex >= 0) {
        db.changes[existingIndex] = nextChange;
    }
    else {
        db.changes.unshift(nextChange);
    }
    const site = findSiteByUrl(db.sites, normalizedSiteUrl);
    if (!site) {
        db.sites.push(createSiteRecord({
            siteUrl: normalizedSiteUrl,
            siteName: payload.site.name
        }));
    }
    await writeDb(db);
    res.json({
        ok: true,
        threadId: nextChange.discordThreadId || null,
        requestId: payload.event.requestId
    });
});
app.get("/api/inbox", async (req, res) => {
    if (req.header("x-dcb-shared-secret") !== process.env.BRIDGE_SHARED_SECRET) {
        res.status(401).json({ error: "Invalid shared secret." });
        return;
    }
    const db = await readDb();
    const siteUrl = req.query.siteUrl?.toString();
    const normalizedSiteUrl = siteUrl ? normalizeUrl(siteUrl) : null;
    const items = db.changes
        .filter((change) => (normalizedSiteUrl ? normalizeUrl(change.siteUrl) === normalizedSiteUrl : true))
        .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
        .map((change) => ({
        requestId: change.externalRequestId || change.id,
        threadId: change.discordThreadId || null,
        siteUrl: change.siteUrl,
        siteName: findSiteByUrl(db.sites, change.siteUrl)?.siteName || change.siteUrl,
        status: change.status,
        adminUrl: change.wpAdminEditUrl,
        postId: change.postId,
        postTitle: change.postTitle,
        username: change.requestedBy,
        message: change.summary,
        lastUpdatedAt: change.updatedAt
    }));
    res.json({ items });
});
