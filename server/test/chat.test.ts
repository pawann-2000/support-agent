import request from "supertest";
import { describe, expect, test, vi } from "vite-plus/test";
import { createLlm } from "../src/agent/llm.ts";
import type { Llm } from "../src/agent/llm.ts";
import { HttpError } from "../src/http/errors.ts";
import { Conversation } from "../src/models/conversation.ts";
import { Message } from "../src/models/message.ts";
import {
  FakeLlm,
  callTools,
  chat,
  makeApp,
  say,
  setupTestDatabase,
  signUp,
  testConfig,
} from "./helpers.ts";

setupTestDatabase();

describe("protected routes", () => {
  test.each([
    ["post", "/chat/send"],
    ["post", "/chat/confirm"],
    ["get", "/chat/history"],
    ["get", "/chat/history/0123456789abcdef01234567"],
  ] as const)("%s %s needs a session", async (method, path) => {
    const res = await request(makeApp())[method](path).send({ message: "hi" });
    expect(res.status).toBe(401);
  });
});

describe("POST /chat/send", () => {
  test("starts a conversation, saves both messages and returns the reply", async () => {
    const llm = new FakeLlm().reply(say("Hello! How can I help?"));
    const { agent } = await signUp(makeApp(llm));

    const res = await chat(agent, { message: "  Where is my order?\nIt was due Monday.  " });

    expect(res.status).toBe(200);
    expect(res.body.conversation).toMatchObject({
      title: "Where is my order?",
      status: "open",
      pendingAction: null,
    });
    expect(
      res.body.messages.map((m: { role: string; content: string }) => [m.role, m.content]),
    ).toEqual([
      ["user", "Where is my order?\nIt was due Monday."],
      ["assistant", "Hello! How can I help?"],
    ]);

    const [agentCall] = llm.agentRequests();
    expect(agentCall.messages[0].role).toBe("system");
    expect(agentCall.messages.slice(1)).toEqual([
      { role: "user", content: "Where is my order?\nIt was due Monday." },
    ]);
    expect(await Message.countDocuments()).toBe(2);
  });

  test("sends earlier messages of the conversation as context", async () => {
    const llm = new FakeLlm().reply(say("First answer"), say("Second answer"));
    const { agent } = await signUp(makeApp(llm));

    const first = await chat(agent, { message: "First question" });
    const conversationId = first.body.conversation.id;
    const second = await chat(agent, { message: "Second question", conversationId });

    expect(second.status).toBe(200);
    expect(second.body.conversation.id).toBe(conversationId);
    expect(llm.agentRequests()[1].messages.slice(1)).toEqual([
      { role: "user", content: "First question" },
      { role: "assistant", content: "First answer" },
      { role: "user", content: "Second question" },
    ]);
    expect(await Conversation.countDocuments()).toBe(1);
  });

  test("sends at most the 20 most recent messages as context", async () => {
    const llm = new FakeLlm();
    const { agent } = await signUp(makeApp(llm));

    const first = await chat(agent, { message: "m1" });
    const conversationId = first.body.conversation.id;
    for (let i = 2; i <= 12; i++) {
      await Conversation.updateOne({ _id: conversationId }, { turns: 0 });
      await chat(agent, { message: `m${i}`, conversationId });
    }

    const last = llm.agentRequests().at(-1)?.messages.slice(1) ?? [];
    expect(last).toHaveLength(21);
    expect(last[0].content).toBe("m2");
    expect(last.at(-1)?.content).toBe("m12");
  });

  test("streams each check and the answer, then the saved result", async () => {
    const llm = new FakeLlm()
      .route("order_status")
      .reply(callTools(["list_orders", {}]), say("You have five orders."));
    const { agent } = await signUp(makeApp(llm));

    const res = await chat(agent, { message: "Show my orders" });

    expect(res.status).toBe(200);
    expect(res.events.slice(0, 2)).toEqual([
      { type: "step", label: "Checked your recent orders" },
      { type: "text", text: "You have five orders." },
    ]);
    expect(res.events[2].type).toBe("done");
    expect(res.events).toHaveLength(3);
    expect(res.body.messages[1]).toMatchObject({
      content: "You have five orders.",
      steps: ["Checked your recent orders"],
    });
  });

  test("ends the stream with an error event when the AI fails mid-turn, and stores nothing", async () => {
    const llm = new FakeLlm()
      .route("order_status")
      .reply(callTools(["list_orders", {}]), new HttpError(429, "ai_rate_limited", "AI busy"));
    const { agent } = await signUp(makeApp(llm));

    const res = await chat(agent, { message: "Show my orders" });

    expect(res.status).toBe(200);
    expect(res.events.map((event) => event.type)).toEqual(["step", "error"]);
    expect(res.events[1]).toEqual({
      type: "error",
      status: 429,
      error: { code: "ai_rate_limited", message: "AI busy" },
    });
    expect(await Conversation.countDocuments()).toBe(0);
    expect(await Message.countDocuments()).toBe(0);
  });

  test("finishes and saves the turn when the customer leaves mid-reply", async () => {
    const fake = new FakeLlm()
      .route("order_status")
      .reply(callTools(["list_orders", {}]), say("Here are your orders."));
    const resume = Promise.withResolvers<void>();
    const llm: Llm = {
      configured: true,
      async complete(req) {
        if (fake.agentRequests().length === 1) {
          await resume.promise;
        }
        return fake.complete(req);
      },
    };
    const app = makeApp(llm);
    const signup = await request(app)
      .post("/auth/signup")
      .send({ name: "Ada", email: "ada@example.com", password: "correct horse battery" });
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const leave = new AbortController();

    const res = await fetch(`http://127.0.0.1:${port}/chat/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: signup.headers["set-cookie"][0] },
      body: JSON.stringify({ message: "Show my orders" }),
      signal: leave.signal,
    });
    const first = await res.body?.getReader().read();
    leave.abort();
    await vi.waitFor(
      () =>
        new Promise<void>((resolve, reject) => {
          server.getConnections((_error, open) =>
            open === 0 ? resolve() : reject(new Error("still connected")),
          );
        }),
    );
    resume.resolve();

    expect(new TextDecoder().decode(first?.value)).toContain('"type":"step"');
    await vi.waitFor(async () => expect(await Message.countDocuments()).toBe(2));
    server.close();
  });

  test("stores nothing when the AI fails before anything streamed, and passes on its status", async () => {
    const llm = new FakeLlm().route(new HttpError(429, "ai_rate_limited", "AI busy"));
    const { agent } = await signUp(makeApp(llm));

    const res = await chat(agent, { message: "Hello?" });

    expect(res.status).toBe(429);
    expect(res.body.error).toEqual({ code: "ai_rate_limited", message: "AI busy" });
    expect(await Conversation.countDocuments()).toBe(0);
    expect(await Message.countDocuments()).toBe(0);
  });

  test("answers 503 when the AI is not configured", async () => {
    const config = testConfig();
    const llm = createLlm({ ...config.ai, apiKey: undefined, configured: false });
    const { agent } = await signUp(makeApp(llm, config));

    const res = await chat(agent, { message: "Hello?" });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("ai_not_configured");
  });

  test.each([
    ["an empty message", { message: "   " }],
    ["a message over 4000 characters", { message: "x".repeat(4001) }],
    ["no message", {}],
  ])("rejects %s", async (_label, body) => {
    const { agent } = await signUp(makeApp());
    const res = await chat(agent, body);

    expect(res.status).toBe(400);
    expect(res.body.error.fields).toHaveProperty("message");
  });

  test("rate limits each user separately", async () => {
    const app = makeApp(new FakeLlm(), testConfig({ chatRateLimit: 2 }));
    const ada = (await signUp(app, "ada@example.com")).agent;
    const bob = (await signUp(app, "bob@example.com")).agent;

    expect((await chat(ada, { message: "1" })).status).toBe(200);
    expect((await chat(ada, { message: "2" })).status).toBe(200);
    expect((await chat(ada, { message: "3" })).status).toBe(429);
    expect((await chat(bob, { message: "1" })).status).toBe(200);
  });
});

describe("history", () => {
  test("lists only the signed-in user's conversations, most recent first", async () => {
    const app = makeApp();
    const ada = (await signUp(app, "ada@example.com")).agent;
    const bob = (await signUp(app, "bob@example.com")).agent;

    const older = await chat(ada, { message: "Refund question" });
    await chat(ada, { message: "Shipping question" });
    await chat(bob, { message: "Bob's question" });
    await chat(ada, { message: "Follow-up", conversationId: older.body.conversation.id });

    const res = await ada.get("/chat/history");

    expect(res.status).toBe(200);
    expect(res.body.conversations.map((c: { title: string }) => c.title)).toEqual([
      "Refund question",
      "Shipping question",
    ]);
  });

  test("returns one conversation's messages oldest first", async () => {
    const { agent } = await signUp(makeApp(new FakeLlm().reply(say("A1"), say("A2"))));
    const first = await chat(agent, { message: "Q1" });
    const id = first.body.conversation.id;
    await chat(agent, { message: "Q2", conversationId: id });

    const res = await agent.get(`/chat/history/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: { content: string }) => m.content)).toEqual([
      "Q1",
      "A1",
      "Q2",
      "A2",
    ]);
  });

  test("hides other users' conversations behind a 404", async () => {
    const app = makeApp();
    const ada = (await signUp(app, "ada@example.com")).agent;
    const bob = (await signUp(app, "bob@example.com")).agent;
    const id = (await chat(ada, { message: "Private" })).body.conversation.id;

    expect((await bob.get(`/chat/history/${id}`)).status).toBe(404);
    expect((await chat(bob, { message: "Sneaky", conversationId: id })).status).toBe(404);
    expect(
      (await bob.post("/chat/confirm").send({ conversationId: id, token: "x", approve: true }))
        .status,
    ).toBe(404);
    expect((await bob.get("/chat/history/not-an-id")).status).toBe(404);
    expect(await Message.countDocuments({ conversationId: id })).toBe(2);
  });
});
