import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll } from "vite-plus/test";
import { z } from "zod";
import type { Completion, CompletionRequest, Llm } from "../src/agent/llm.ts";
import type { Intent } from "../src/agent/router.ts";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import type { Config } from "../src/config.ts";
import { Conversation } from "../src/models/conversation.ts";
import { Message } from "../src/models/message.ts";
import { User } from "../src/models/user.ts";
import { Order } from "../src/store/orders.ts";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    ...loadConfig({
      NODE_ENV: "test",
      JWT_SECRET: "test-secret-that-is-at-least-32-chars",
      AI_API_KEY: "test",
    }),
    ...overrides,
  };
}

const usage = { input: 0, output: 0 };

export function say(content: string): Completion {
  return { content, toolCalls: [], usage };
}

export function callTools(...calls: Array<[name: string, args: object | string]>): Completion {
  return {
    content: "",
    toolCalls: calls.map(([name, args], i) => ({
      id: `call_${i}`,
      name,
      arguments: typeof args === "string" ? args : JSON.stringify(args),
    })),
    usage,
  };
}

export function routeTo(
  intent: Intent,
  extra: { wants_human?: boolean; sentiment?: string; language?: string; resolved?: boolean } = {},
): Completion {
  return callTools([
    "route",
    {
      intent,
      wants_human: false,
      language: "English",
      sentiment: "neutral",
      resolved: false,
      ...extra,
    },
  ]);
}

export class FakeLlm implements Llm {
  configured = true;
  requests: Array<CompletionRequest> = [];
  private routes: Array<Completion | Error> = [];
  private replies: Array<Completion | Error> = [];

  route(...routes: Array<Intent | Completion | Error>): this {
    this.routes.push(...routes.map((r) => (typeof r === "string" ? routeTo(r) : r)));
    return this;
  }

  reply(...replies: Array<Completion | Error>): this {
    this.replies.push(...replies);
    return this;
  }

  agentRequests(): Array<CompletionRequest> {
    return this.requests.filter((r) => r.forceTool === undefined);
  }

  async complete(req: CompletionRequest): Promise<Completion> {
    this.requests.push(req);
    const isRoute = req.forceTool === "route";
    const next =
      (isRoute ? this.routes : this.replies).shift() ??
      (isRoute ? routeTo("other") : say(`Echo: ${req.messages.at(-1)?.content}`));
    if (next instanceof Error) {
      throw next;
    }
    if (next.content) {
      req.onText?.(next.content);
    }
    return next;
  }
}

export function setupTestDatabase(): void {
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    await Promise.all([User.init(), Conversation.init(), Message.init(), Order.init()]);
  });

  afterEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Conversation.deleteMany({}),
      Message.deleteMany({}),
      Order.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod?.stop();
  });
}

export function makeApp(llm: Llm = new FakeLlm(), config: Config = testConfig()) {
  return createApp(config, llm);
}

export async function signUp(app: ReturnType<typeof makeApp>, email = "ada@example.com") {
  const agent = request.agent(app);
  const res = await agent
    .post("/auth/signup")
    .send({ name: "Ada", email, password: "correct horse battery" });
  if (res.status !== 201) {
    throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, userId: String(res.body.user.id) };
}

const StreamEvent = z.looseObject({ type: z.string() });

export async function chat(
  agent: ReturnType<typeof request.agent>,
  body: { message?: string; conversationId?: string },
) {
  const res = await agent.post("/chat/send").send(body);
  const events =
    res.type === "text/event-stream"
      ? res.text
          .split("\n\n")
          .filter(Boolean)
          .map((frame) => StreamEvent.parse(JSON.parse(frame.replace(/^data: /, ""))))
      : [];
  return {
    status: res.status,
    body: events.find((event) => event.type === "done") ?? res.body,
    events,
  };
}

export async function orderWith(userId: string, itemName: string) {
  const order = await Order.findOne({ userId, "items.name": itemName });
  const item = order?.items.find((i) => i.name === itemName);
  if (!order || !item) {
    throw new Error(`no demo order with ${itemName}`);
  }
  return { order, item, number: order.number };
}
