import { rateLimit } from "express-rate-limit";
import type { Config } from "../config.ts";
import { currentUserId } from "../auth/session.ts";

const FIFTEEN_MINUTES = 15 * 60_000;

function options(windowMs: number, limit: number, message: string) {
  return {
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message } },
  } as const;
}

export function loginRateLimit(config: Config) {
  return rateLimit({
    ...options(
      FIFTEEN_MINUTES,
      config.authRateLimit,
      "Too many failed sign-in attempts. Try again in a few minutes.",
    ),
    skipSuccessfulRequests: true,
  });
}

export function signupRateLimit(config: Config) {
  return rateLimit(
    options(
      FIFTEEN_MINUTES,
      config.authRateLimit,
      "Too many sign-up attempts. Try again in a few minutes.",
    ),
  );
}

export function chatRateLimit(config: Config) {
  return rateLimit({
    ...options(
      60_000,
      config.chatRateLimit,
      "You're sending messages too quickly. Wait a moment and try again.",
    ),
    keyGenerator: (_req, res) => currentUserId(res),
  });
}
