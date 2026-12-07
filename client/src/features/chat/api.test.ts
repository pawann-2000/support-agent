import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { sendMessage } from "./api";

function reply(...events: Array<object>) {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { headers: { "Content-Type": "text/event-stream" } })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const conversation = {
  id: "c1",
  title: "Where is my order?",
  status: "open",
  pendingAction: null,
  rating: null,
  createdAt: "2026-12-06T00:00:00.000Z",
  updatedAt: "2026-12-06T00:00:00.000Z",
};

describe("sendMessage", () => {
  test("reports progress, then returns the saved conversation and messages", async () => {
    reply(
      { type: "step", label: "Checked your recent orders" },
      { type: "text", text: "It ships " },
      { type: "text", text: "today." },
      { type: "done", conversation, messages: [] },
    );
    const onProgress = vi.fn();

    await expect(sendMessage({ message: "Where is my order?" }, onProgress)).resolves.toEqual({
      conversation,
      messages: [],
    });
    expect(onProgress.mock.calls).toEqual([
      [{ type: "step", label: "Checked your recent orders" }],
      [{ type: "text", text: "It ships " }],
      [{ type: "text", text: "today." }],
    ]);
  });

  test("fails when the stream ends before the reply was saved", async () => {
    reply({ type: "text", text: "It ships" });

    await expect(sendMessage({ message: "Where is my order?" }, () => {})).rejects.toMatchObject({
      message: "The reply was cut off. Please try again.",
    });
  });
});
