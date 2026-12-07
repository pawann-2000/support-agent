import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import type { Config } from "../config.ts";
import { currentUserId, endSession, requireAuth, startSession } from "../auth/session.ts";
import { HttpError, parseBody } from "../http/errors.ts";
import { loginRateLimit, signupRateLimit } from "../http/rate-limit.ts";
import { User, toPublicUser } from "../models/user.ts";
import { seedDemoOrders } from "../store/orders.ts";

const email = z
  .string({ error: "Email is required." })
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address."));

const SignupBody = z.object({
  name: z
    .string({ error: "Name is required." })
    .trim()
    .min(1, "Name is required.")
    .max(80, "Use at most 80 characters."),
  email,
  password: z
    .string({ error: "Password is required." })
    .min(8, "Use at least 8 characters.")
    .refine((p) => new TextEncoder().encode(p).length <= 72, "Use at most 72 bytes."),
});

const LoginBody = z.object({
  email,
  password: z.string({ error: "Password is required." }).min(1, "Password is required."),
});

const DUPLICATE_KEY = 11_000;

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === DUPLICATE_KEY
  );
}

export function authRouter(config: Config): Router {
  const router = Router();
  // Unknown emails are checked against this so they take as long as a wrong password.
  const dummyHash = bcrypt.hashSync(randomBytes(16).toString("hex"), config.bcryptRounds);

  router.post("/signup", signupRateLimit(config), async (req, res) => {
    const { name, email, password } = parseBody(SignupBody, req.body);
    const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
    const user = await User.create({ name, email, passwordHash }).catch((error: unknown) => {
      if (isDuplicateKey(error)) {
        const message = "An account with this email already exists.";
        throw new HttpError(409, "email_taken", message, { email: message });
      }
      throw error;
    });
    await seedDemoOrders(user._id);
    startSession(res, config, user._id.toString());
    res.status(201).json({ user: toPublicUser(user) });
  });

  router.post("/login", loginRateLimit(config), async (req, res) => {
    const { email, password } = parseBody(LoginBody, req.body);
    const user = await User.findOne({ email }).select("+passwordHash");
    const matches = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !matches) {
      throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
    }
    startSession(res, config, user._id.toString());
    res.json({ user: toPublicUser(user) });
  });

  router.post("/logout", (_req, res) => {
    endSession(res, config);
    res.status(204).end();
  });

  router.get("/me", requireAuth(config), async (_req, res) => {
    const user = await User.findById(currentUserId(res));
    if (!user) {
      endSession(res, config);
      throw new HttpError(401, "unauthenticated", "Please sign in to continue.");
    }
    res.json({ user: toPublicUser(user) });
  });

  return router;
}
