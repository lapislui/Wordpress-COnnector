export type ReviewStatus =
  | "draft"
  | "pending_review"
  | "changes_requested"
  | "approved"
  | "declined"
  | "completed";

export type UserRole = "developer" | "client" | "admin" | "editor" | "reviewer";

export interface FileAttachment {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface ReviewComment {
  id: string;
  authorUserId?: string;
  authorName: string;
  authorEmail: string;
  message: string;
  createdAt: string;
  attachments?: FileAttachment[];
}

export interface ElementFeedback {
  selector: string;
  textPreview: string;
  elementTag: string;
  pageTitle: string;
  feedbackType: "approved" | "declined" | "change_requested";
}

export interface ChangeRequest {
  id: string;
  siteId?: string;
  externalRequestId?: string;
  discordThreadId?: string;
  siteUrl: string;
  pageUrl: string;
  postId: number;
  postTitle: string;
  wpAdminEditUrl: string;
  summary: string;
  status: ReviewStatus;
  statusLabel?: string;
  priority?: "low" | "normal" | "high" | "urgent";
  requestedBy: string;
  requestedByUserId?: string;
  requestedByEmail?: string;
  assignedClientEmail: string;
  assignedClientUserId?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  lastNotifiedAt?: string;
  comments: ReviewComment[];
  attachments?: FileAttachment[];
  elementFeedback?: ElementFeedback;
  snapshot?: {
    title?: string;
    content?: string;
    meta?: Record<string, string>;
  };
}

export interface UserRecord {
  id: string;
  email: string;
  password: string;
  displayName: string;
  role: UserRole;
  siteIds: string[];
  wordpressUsername?: string;
  notificationPreferences?: {
    email: boolean;
    discord: boolean;
    inApp: boolean;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface SiteRecord {
  id: string;
  siteUrl: string;
  siteName: string;
  wordpressApiKey: string;
  bridgeSharedSecret: string;
  discordChannelId?: string;
  allowedIps?: string[];
  lastSyncAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  siteId?: string;
  changeId?: string;
  actorUserId?: string;
  actorName: string;
  actorRole: UserRole | "wordpress" | "system";
  action: string;
  message: string;
  metadata?: Record<string, string>;
  createdAt: string;
}

export interface DatabaseShape {
  sites: SiteRecord[];
  users: UserRecord[];
  changes: ChangeRequest[];
  auditLogs: AuditLogRecord[];
}
