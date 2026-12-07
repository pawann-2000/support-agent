import { randomBytes } from "node:crypto";
import { z } from "zod";

const PROFILES = {
  development: {
    cookieSecure: false,
    trustProxy: 0,
    bcryptRounds: 10,
    authLimit: 100,
    chatLimit: 30,
  },
  test: { cookieSecure: false, trustProxy: 0, bcryptRounds: 4, authLimit: 1000, chatLimit: 1000 },
  production: { cookieSecure: true, trustProxy: 1, bcryptRounds: 12, authLimit: 20, chatLimit: 10 },
};

export const OPENROUTER_URL = "https://openrouter.ai/api/v1";

const emptyAsUndefined = (value: unknown) => (value === "" ? undefined : value);

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017/support-agent"),
  JWT_SECRET: z.preprocess(emptyAsUndefined, z.string().min(32).optional()),
  COOKIE_SECURE: z.preprocess(
    emptyAsUndefined,
    z
      .enum(["true", "false"])
      .transform((v) => v === "true")
      .optional(),
  ),
  TRUST_PROXY: z.preprocess(emptyAsUndefined, z.coerce.number().int().nonnegative().optional()),
  AI_BASE_URL: z.url().default(OPENROUTER_URL),
  AI_API_KEY: z.preprocess(emptyAsUndefined, z.string().optional()),
  AI_MODEL: z.string().min(1).default("openrouter/free"),
  CLIENT_DIR: z.preprocess(emptyAsUndefined, z.string().optional()),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const parsed = Env.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;
  const profile = PROFILES[env.NODE_ENV];

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    mongoUri: env.MONGODB_URI,
    jwtSecret: env.JWT_SECRET ?? randomBytes(48).toString("hex"),
    jwtSecretGenerated: env.JWT_SECRET === undefined,
    cookieSecure: env.COOKIE_SECURE ?? profile.cookieSecure,
    trustProxy: env.TRUST_PROXY ?? profile.trustProxy,
    bcryptRounds: profile.bcryptRounds,
    authRateLimit: profile.authLimit,
    chatRateLimit: profile.chatLimit,
    // Set: the server also serves the built client from this directory, and the API moves to /api.
    clientDir: env.CLIENT_DIR,
    ai: {
      baseUrl: env.AI_BASE_URL.replace(/\/+$/, ""),
      apiKey: env.AI_API_KEY,
      model: env.AI_MODEL,
      configured: env.AI_API_KEY !== undefined || !env.AI_BASE_URL.startsWith(OPENROUTER_URL),
    },
  };
}
