import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { ApiError, api, stream } from "./api";

function stubFetch(result: Response | Error) {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
    if (result instanceof Error) {
      throw result;
    }
    return result;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const Ok = z.object({ ok: z.literal(true) });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  test("sends JSON to /api and returns the parsed body", async () => {
    const fetchMock = stubFetch(json(200, { ok: true }));

    await expect(api("POST", "/chat/send", Ok, { message: "hi" })).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/chat/send");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ message: "hi" }));
  });

  test("throws the server's message and field errors", async () => {
    stubFetch(
      json(400, {
        error: {
          code: "validation_failed",
          message: "Some fields are invalid.",
          fields: { email: "Bad" },
        },
      }),
    );

    const error = await api("POST", "/auth/signup", Ok, {}).catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      message: "Some fields are invalid.",
      fields: { email: "Bad" },
    });
  });

  test("explains an error response that is not JSON", async () => {
    stubFetch(new Response("<html>Bad Gateway</html>", { status: 502 }));

    await expect(api("GET", "/chat/history", Ok)).rejects.toMatchObject({
      status: 502,
      message: "The server could not handle the request (HTTP 502).",
    });
  });

  test("reports a network failure as status 0", async () => {
    stubFetch(new TypeError("Failed to fetch"));

    await expect(api("GET", "/chat/history", Ok)).rejects.toMatchObject({ status: 0 });
  });

  test("accepts an empty 204 response", async () => {
    stubFetch(new Response(null, { status: 204 }));

    await expect(api("POST", "/auth/logout", z.null())).resolves.toBeNull();
  });

  test("rejects a success response with an unexpected shape", async () => {
    stubFetch(json(200, { ok: "yes" }));

    await expect(api("GET", "/chat/history", Ok)).rejects.toMatchObject({
      message: "The server sent an unexpected response.",
    });
  });
});

function eventStream(...parts: Array<string>) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const part of parts) {
          controller.enqueue(new TextEncoder().encode(part));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
}

const Event = z.object({ type: z.string(), n: z.number().optional() });

describe("stream", () => {
  test("passes each event on, across split frames, and returns the last", async () => {
    stubFetch(
      eventStream(
        'data: {"type":"a","n":1}\n\ndata: {"type"',
        ':"a","n":2}\n\n',
        'data: {"type":"done"}\n\n',
      ),
    );
    const onEvent = vi.fn();

    await expect(stream("/chat/send", { message: "hi" }, Event, onEvent)).resolves.toEqual({
      type: "done",
    });
    expect(onEvent.mock.calls).toEqual([
      [{ type: "a", n: 1 }],
      [{ type: "a", n: 2 }],
      [{ type: "done" }],
    ]);
  });

  test("throws an error event with the status it carries", async () => {
    stubFetch(
      eventStream(
        'data: {"type":"a"}\n\n',
        'data: {"type":"error","status":429,"error":{"code":"ai_rate_limited","message":"AI busy"}}\n\n',
      ),
    );

    await expect(stream("/chat/send", {}, Event, () => {})).rejects.toMatchObject({
      status: 429,
      message: "AI busy",
    });
  });

  test("reports a connection that drops mid-reply as status 0", async () => {
    stubFetch(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"type":"a"}\n\n'));
            controller.error(new TypeError("network error"));
          },
        }),
      ),
    );

    await expect(stream("/chat/send", {}, Event, () => {})).rejects.toMatchObject({ status: 0 });
  });

  test("throws the server's error when the request is refused before streaming", async () => {
    stubFetch(json(429, { error: { code: "rate_limited", message: "Slow down." } }));

    await expect(stream("/chat/send", {}, Event, () => {})).rejects.toMatchObject({
      status: 429,
      message: "Slow down.",
    });
  });
});
