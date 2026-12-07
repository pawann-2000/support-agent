import { parseCookie } from "cookie";
import type { CookieOptions, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import type { Config } from "../config.ts";
import { HttpError } from "../http/errors.ts";

export const SESSION_COOKIE = "sa_session";
const SESSION_DAYS = 7;

function cookieOptions(config: Config): CookieOptions {
  return { httpOnly: true, secure: config.cookieSecure, sameSite: "strict", path: "/" };
}

export function startSession(res: Response, config: Config, userId: string): void {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: `${SESSION_DAYS}d`,
  });
  res.cookie(SESSION_COOKIE, token, {
    ...cookieOptions(config),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function endSession(res: Response, config: Config): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions(config));
}

function verifiedUserId(token: string | undefined, secret: string): string | null {
  if (!token) {
    return null;
  }
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function requireAuth(config: Config): RequestHandler {
  return (req, res, next) => {
    const token = parseCookie(req.headers.cookie ?? "")[SESSION_COOKIE];
    const userId = verifiedUserId(token, config.jwtSecret);
    if (!userId) {
      throw new HttpError(401, "unauthenticated", "Please sign in to continue.");
    }
    res.locals.userId = userId;
    next();
  };
}

export function currentUserId(res: Response): string {
  return String(res.locals.userId);
}
