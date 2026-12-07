import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { createLlm } from "../src/agent/llm.ts";
import { redact } from "../src/agent/redact.ts";
import { loadConfig } from "../src/config.ts";
import { titleFromMessage } from "../src/models/conversation.ts";

describe("loadConfig", () => {
  test("development allows plain-http cookies and generates a secret when none is set", () => {
    const config = loadConfig({});
    expect(config.env).toBe("development");
    expect(config.cookieSecure).toBe(false);
    expect(config.jwtSecretGenerated).toBe(true);
    expect(config.jwtSecret).toHaveLength(96);
  });

  test("production is stricter, and env vars override it", () => {
    const production = loadConfig({ NODE_ENV: "production" });
    expect(production.cookieSecure).toBe(true);
    expect(production.trustProxy).toBe(1);
    expect(production.chatRateLimit).toBe(10);

    const overridden = loadConfig({
      NODE_ENV: "production",
      COOKIE_SECURE: "false",
      TRUST_PROXY: "2",
    });
    expect(overridden.cookieSecure).toBe(false);
    expect(overridden.trustProxy).toBe(2);
  });

  test("refuses a JWT secret shorter than 32 characters", () => {
    expect(() => loadConfig({ JWT_SECRET: "too-short" })).toThrow(/JWT_SECRET/);
  });

  test("treats OpenRouter without a key as not configured, a self-hosted server as configured", () => {
    expect(loadConfig({}).ai.configured).toBe(false);
    expect(loadConfig({ AI_API_KEY: "sk-or-x" }).ai.configured).toBe(true);
    expect(loadConfig({ AI_BASE_URL: "http://localhost:11434/v1/" }).ai).toMatchObject({
      configured: true,
      baseUrl: "http://localhost:11434/v1",
    });
  });
});

describe("titleFromMessage", () => {
  test("uses the first line", () => {
    expect(titleFromMessage("  Refund for order 42\nmore detail")).toBe("Refund for order 42");
  });

  test("shortens long lines at a word boundary", () => {
    const title = titleFromMessage(
      "I was charged twice for my subscription this month and would like one of the charges refunded",
    );
    expect(title).toBe("I was charged twice for my subscription this month and…");
  });
});

function stubFetch(respond: () => Response) {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => respond());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function failFetchWith(error: Error) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw error;
    }),
  );
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

interface Delta {
  content?: string | null;
  reasoning?: string;
  tool_calls?: Array<{
    index: number;
    id?: string;
    function: { name?: string; arguments: string };
  }>;
}

interface Chunk {
  choices?: Array<{ delta?: Delta; error?: { code: number }; finish_reason?: string }>;
  error?: { code: number; message?: string };
  usage?: { prompt_tokens: number; completion_tokens: number };
}

const frame = (chunk: Chunk | string) =>
  `data: ${typeof chunk === "string" ? chunk : JSON.stringify(chunk)}\n\n`;

const delta = (fields: Delta): Chunk => ({ choices: [{ delta: fields }] });

function sse(...parts: Array<string | Uint8Array>) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const part of parts) {
          controller.enqueue(typeof part === "string" ? new TextEncoder().encode(part) : part);
        }
        controller.close();
      },
    }),
  );
}

describe("createLlm", () => {
  const ai = loadConfig({ AI_API_KEY: "sk-or-test" }).ai;
  const request = {
    messages: [{ role: "user" as const, content: "Hi" }],
    tools: [],
    signal: new AbortController().signal,
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("streams from OpenRouter, only via providers that support every parameter", async () => {
    const fetchMock = stubFetch(() =>
      sse(
        frame(delta({ content: "  Hello there  " })),
        frame({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } }),
        frame("[DONE]"),
      ),
    );

    await expect(createLlm(ai).complete({ ...request, forceTool: "route" })).resolves.toEqual({
      content: "Hello there",
      toolCalls: [],
      usage: { input: 12, output: 3 },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer sk-or-test");
    expect(JSON.parse(String(init.body))).toEqual({
      model: "openrouter/free",
      messages: request.messages,
      tools: [],
      tool_choice: { type: "function", function: { name: "route" } },
      stream: true,
      provider: { require_parameters: true },
    });
  });

  test("asks other APIs for usage instead of sending OpenRouter options", async () => {
    const fetchMock = stubFetch(() => sse(frame(delta({ content: "Hi" }))));
    const local = loadConfig({ AI_BASE_URL: "http://localhost:11434/v1" }).ai;

    await createLlm(local).complete(request);

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.provider).toBeUndefined();
    expect(body.stream_options).toEqual({ include_usage: true });
    expect(body.tool_choice).toBe("auto");
    expect(new Headers(fetchMock.mock.calls[0][1].headers).has("Authorization")).toBe(false);
  });

  test("passes text on as it arrives, across split frames and characters", async () => {
    const rupee = new TextEncoder().encode(frame(delta({ content: " ₹1,299." })));
    const cut = rupee.indexOf(0xe2) + 1;
    stubFetch(() =>
      sse(
        ": OPENROUTER PROCESSING\n\n",
        'data: {"choices":[{"del',
        'ta":{"content":"It costs"}}]}\n',
        "\n",
        rupee.slice(0, cut),
        rupee.slice(cut),
        frame("[DONE]"),
      ),
    );
    const onText = vi.fn();

    await expect(createLlm(ai).complete({ ...request, onText })).resolves.toMatchObject({
      content: "It costs ₹1,299.",
    });
    expect(onText.mock.calls).toEqual([["It costs"], [" ₹1,299."]]);
  });

  test("assembles tool calls from fragments, with empty arguments as {}", async () => {
    stubFetch(() =>
      sse(
        frame(
          delta({
            tool_calls: [
              { index: 0, id: "c1", function: { name: "get_order", arguments: '{"order_' } },
            ],
          }),
        ),
        frame(delta({ tool_calls: [{ index: 0, function: { arguments: 'number":"OD1"}' } }] })),
        frame(
          delta({
            tool_calls: [{ index: 1, id: "c2", function: { name: "list_orders", arguments: "" } }],
          }),
        ),
        frame("[DONE]"),
      ),
    );

    await expect(createLlm(ai).complete(request)).resolves.toMatchObject({
      content: "",
      toolCalls: [
        { id: "c1", name: "get_order", arguments: '{"order_number":"OD1"}' },
        { id: "c2", name: "list_orders", arguments: "{}" },
      ],
    });
  });

  test.each([
    ["a 429", 429, json(429, { error: { code: 429, message: "Rate limit exceeded" } })],
    ["a bad key", 502, json(401, { error: { code: 401, message: "No auth" } })],
    [
      "a body that is not JSON",
      502,
      () => new Response("<html>Bad gateway</html>", { status: 502 }),
    ],
    [
      "an error chunk mid-stream",
      502,
      () =>
        sse(
          frame(delta({ content: "Your order" })),
          frame({
            error: { code: 502, message: "Provider disconnected" },
            choices: [{ delta: { content: "" }, finish_reason: "error" }],
          }),
        ),
    ],
    ["a rate limit as the only chunk", 429, () => sse(frame({ error: { code: 429 } }))],
    [
      "a busy provider on the choice",
      429,
      () => sse(frame({ choices: [{ error: { code: 429 } }] })),
    ],
    ["an empty reply", 502, () => sse(frame(delta({ content: null })), frame("[DONE]"))],
    ["a chunk that is not JSON", 502, () => sse(frame("{oops"))],
  ])("maps %s to HTTP %s", async (_label, expected, respond) => {
    stubFetch(respond);
    await expect(createLlm(ai).complete(request)).rejects.toMatchObject({ status: expected });
  });

  test("leaves an empty reply to a forced tool call for the caller, since Ollama ignores tool_choice", async () => {
    stubFetch(() => sse(frame(delta({ content: "", reasoning: "Hmm." })), frame("[DONE]")));

    await expect(createLlm(ai).complete({ ...request, forceTool: "route" })).resolves.toEqual({
      content: "",
      toolCalls: [],
      usage: { input: 0, output: 0 },
    });
    await expect(createLlm(ai).complete(request)).rejects.toMatchObject({ status: 502 });
  });

  test("maps a network failure to 502 and the turn deadline to 504", async () => {
    failFetchWith(new TypeError("fetch failed"));
    await expect(createLlm(ai).complete(request)).rejects.toMatchObject({ status: 502 });
    failFetchWith(new DOMException("The operation timed out.", "TimeoutError"));
    await expect(createLlm(ai).complete(request)).rejects.toMatchObject({
      status: 504,
      code: "ai_timeout",
    });
  });

  test("maps the deadline passing while the reply streams to 504", async () => {
    stubFetch(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(frame(delta({ content: "Your" }))));
              controller.error(new DOMException("The operation timed out.", "TimeoutError"));
            },
          }),
        ),
    );

    await expect(createLlm(ai).complete(request)).rejects.toMatchObject({ code: "ai_timeout" });
  });

  test("does not call the API when no key is configured", async () => {
    const fetchMock = stubFetch(json(200, {}));
    const llm = createLlm({ ...ai, apiKey: undefined, configured: false });

    await expect(llm.complete(request)).rejects.toMatchObject({ code: "ai_not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("redact", () => {
  test.each([
    ["card 4111-1111-1111-1111 please", "card [card number removed] please"],
    ["My password is hunter2!", "My password is [removed]"],
    ["CVV: 123", "CVV: [removed]"],
    ["I forgot my password and pin", "I forgot my password and pin"],
    ["order OD123456789012, phone 9876543210", "order OD123456789012, phone 9876543210"],
    ["tracking 1234567890123", "tracking 1234567890123"],
  ])("%s", (input, expected) => {
    expect(redact(input)).toBe(expected);
  });
});
