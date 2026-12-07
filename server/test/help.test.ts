import request from "supertest";
import { describe, expect, test } from "vite-plus/test";
import { makeApp } from "./helpers.ts";

describe("help center", () => {
  test("lists the articles the assistant answers from, and serves each one", async () => {
    const app = makeApp();

    const list = await request(app).get("/help/articles");
    expect(list.status).toBe(200);
    expect(list.body.articles).toHaveLength(7);
    expect(list.body.articles[1]).toEqual({
      id: "refund-timelines",
      title: "When refunds arrive",
      updated: "2026-11-01",
    });

    const one = await request(app).get("/help/articles/refund-timelines");
    expect(one.status).toBe(200);
    expect(one.body.article.body).toContain("UPI within 1 to 3 business days");
  });

  test("answers 404 for an unknown article", async () => {
    const res = await request(makeApp()).get("/help/articles/constructor");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("article_not_found");
  });
});
