import request from "supertest";
import { describe, expect, test } from "vite-plus/test";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { User } from "../src/models/user.ts";
import { makeApp, testConfig, setupTestDatabase } from "./helpers.ts";

setupTestDatabase();

const ada = { name: "Ada Lovelace", email: "Ada@Example.com", password: "correct horse battery" };

function sessionCookie(res: request.Response): string | undefined {
  return res.get("Set-Cookie")?.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
}

describe("POST /auth/signup", () => {
  test("creates the user, hashes the password with bcrypt and starts a session", async () => {
    const res = await request(makeApp()).post("/auth/signup").send(ada);

    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: "Ada Lovelace",
      email: "ada@example.com",
    });
    expect(JSON.stringify(res.body)).not.toContain("password");

    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);

    const stored = await User.findOne({ email: "ada@example.com" }).select("+passwordHash");
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored?.passwordHash).not.toContain(ada.password);
  });

  test("refuses a second account with the same email, whatever its case", async () => {
    const app = makeApp();
    await request(app).post("/auth/signup").send(ada);
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...ada, email: "ADA@example.com" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("email_taken");
  });

  test.each([
    ["a short password", { ...ada, password: "short" }, "password"],
    ["a password over bcrypt's 72-byte limit", { ...ada, password: "é".repeat(37) }, "password"],
    ["an invalid email", { ...ada, email: "not-an-email" }, "email"],
    ["a blank name", { ...ada, name: "   " }, "name"],
  ])("rejects %s with a field error", async (_label, body, field) => {
    const res = await request(makeApp()).post("/auth/signup").send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_failed");
    expect(res.body.error.fields).toHaveProperty(field);
  });
});

describe("POST /auth/login", () => {
  test("signs in with the right password, case-insensitive email", async () => {
    const app = makeApp();
    await request(app).post("/auth/signup").send(ada);
    const res = await request(app)
      .post("/auth/login")
      .send({ email: "ADA@example.com", password: ada.password });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("ada@example.com");
    expect(sessionCookie(res)).toBeDefined();
  });

  test("gives the same answer for a wrong password and an unknown email", async () => {
    const app = makeApp();
    await request(app).post("/auth/signup").send(ada);

    const wrongPassword = await request(app)
      .post("/auth/login")
      .send({ email: ada.email, password: "nope-nope" });
    const unknownEmail = await request(app)
      .post("/auth/login")
      .send({ email: "who@example.com", password: "nope-nope" });

    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toEqual({
        code: "invalid_credentials",
        message: "Email or password is incorrect.",
      });
      expect(sessionCookie(res)).toBeUndefined();
    }
  });

  test("rate limits failed attempts per client but not successful sign-ins", async () => {
    const config = testConfig({ authRateLimit: 2 });
    const app = makeApp(undefined, config);
    await request(app).post("/auth/signup").send(ada);

    for (let i = 0; i < 3; i++) {
      expect(
        (await request(app).post("/auth/login").send({ email: ada.email, password: ada.password }))
          .status,
      ).toBe(200);
    }
    await request(app).post("/auth/login").send({ email: ada.email, password: "wrong-one" });
    await request(app).post("/auth/login").send({ email: ada.email, password: "wrong-two" });
    const blocked = await request(app)
      .post("/auth/login")
      .send({ email: ada.email, password: ada.password });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");
    expect(blocked.headers["ratelimit-policy"]).toBeDefined();
  });
});

describe("session", () => {
  test("GET /auth/me needs a session", async () => {
    const res = await request(makeApp()).get("/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthenticated");
  });

  test("the cookie from signup identifies the user until logout", async () => {
    const agent = request.agent(makeApp());
    await agent.post("/auth/signup").send(ada);

    const me = await agent.get("/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("ada@example.com");

    const logout = await agent.post("/auth/logout");
    expect(logout.status).toBe(204);
    expect(sessionCookie(logout)).toMatch(/Expires=Thu, 01 Jan 1970/);

    expect((await agent.get("/auth/me")).status).toBe(401);
  });

  test("rejects a token signed with another secret", async () => {
    const signup = await request(makeApp(undefined, testConfig())).post("/auth/signup").send(ada);
    const cookie = sessionCookie(signup)!.split(";")[0];

    const otherServer = makeApp(
      undefined,
      testConfig({ jwtSecret: "another-secret-that-is-32-chars-long" }),
    );
    const res = await request(otherServer).get("/auth/me").set("Cookie", cookie);

    expect(res.status).toBe(401);
  });

  test("a session ends when its user no longer exists", async () => {
    const agent = request.agent(makeApp());
    await agent.post("/auth/signup").send(ada);
    await User.deleteMany({});

    expect((await agent.get("/auth/me")).status).toBe(401);
  });
});
