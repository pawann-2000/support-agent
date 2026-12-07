import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { FakeLlm, makeApp, testConfig } from "./helpers.ts";

describe("serving the client (CLIENT_DIR)", () => {
  let clientDir: string;
  const app = () => makeApp(new FakeLlm(), testConfig({ clientDir }));

  beforeAll(() => {
    clientDir = mkdtempSync(path.join(tmpdir(), "client-"));
    mkdirSync(path.join(clientDir, "assets"));
    writeFileSync(path.join(clientDir, "index.html"), '<div id="root"></div>');
    writeFileSync(path.join(clientDir, "favicon.svg"), "<svg/>");
    writeFileSync(path.join(clientDir, "assets", "index-abc123.js"), "export {};");
  });

  afterAll(() => {
    rmSync(clientDir, { recursive: true, force: true });
  });

  test("answers index.html for the root and for client-side routes, uncached", async () => {
    for (const route of ["/", "/login", "/messages/6b168979fa7c6bbe599de44c"]) {
      const res = await request(app()).get(route);
      expect(res.status).toBe(200);
      expect(res.type).toBe("text/html");
      expect(res.text).toContain('<div id="root">');
      expect(res.headers["cache-control"]).toBe("no-cache");
    }
  });

  test("sends the client's content security policy", async () => {
    const res = await request(app()).get("/");
    expect(res.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  test("serves hashed assets as immutable, and 404s a missing one instead of index.html", async () => {
    const asset = await request(app()).get("/assets/index-abc123.js");
    expect(asset.status).toBe(200);
    expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");

    const missing = await request(app()).get("/assets/gone.js");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("not_found");
  });

  test("serves other files from the client's root", async () => {
    const res = await request(app()).get("/favicon.svg");
    expect(res.status).toBe(200);
    expect(res.type).toBe("image/svg+xml");
  });

  test("moves the API under /api, with JSON errors for unknown routes", async () => {
    const articles = await request(app()).get("/api/help/articles");
    expect(articles.status).toBe(200);
    expect(articles.body.articles).toHaveLength(7);

    const guarded = await request(app()).get("/api/chat/history");
    expect(guarded.status).toBe(401);

    const unknown = await request(app()).get("/api/nope");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("not_found");

    const post = await request(app()).post("/login");
    expect(post.status).toBe(404);
  });

  test("keeps the health check at /health", async () => {
    const res = await request(app()).get("/health");
    expect(res.body).toHaveProperty("aiConfigured", true);
  });

  test("refuses to start without an index.html", () => {
    const empty = path.join(clientDir, "assets");
    expect(() => makeApp(new FakeLlm(), testConfig({ clientDir: empty }))).toThrow(
      /CLIENT_DIR has no index\.html/,
    );
  });
});
