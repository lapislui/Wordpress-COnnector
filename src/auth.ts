import jwt from "jsonwebtoken";
import { z } from "zod";
import { findSiteByUrl, normalizeUrl, readDb } from "./storage.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  siteUrl: z.string().url().optional()
});

export function validateLogin(input: unknown) {
  return loginSchema.parse(input);
}

export async function loginUser(input: unknown) {
  const payload = validateLogin(input);
  const db = await readDb();
  const matchingUsers = db.users.filter(
    (item) => item.email === payload.email && item.password === payload.password
  );
  const developer = matchingUsers.find((item) => item.role === "developer");

  if (developer) {
    const user = developer;
    const token = jwt.sign(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
        siteIds: user.siteIds
      },
      process.env.JWT_SECRET || "change-me",
      { expiresIn: "12h" }
    );

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        siteIds: user.siteIds
      }
    };
  }

  if (!payload.siteUrl) {
    return null;
  }

  const site = findSiteByUrl(db.sites, normalizeUrl(payload.siteUrl));

  if (!site) {
    return null;
  }

  const user = matchingUsers.find((item) => item.siteIds.includes(site.id));

  if (!user) {
    return null;
  }

  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      displayName: user.displayName,
      siteIds: user.siteIds
    },
    process.env.JWT_SECRET || "change-me",
    { expiresIn: "12h" }
  );

  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      siteIds: user.siteIds
    }
  };
}

export function verifyToken(token: string) {
  return jwt.verify(token, process.env.JWT_SECRET || "change-me") as {
    sub: string;
    email: string;
    role: "client" | "developer";
    displayName: string;
    siteIds: string[];
  };
}
