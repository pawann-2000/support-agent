import { z } from "zod";

export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string>;

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

const ErrorBody = z.object({
  error: z.object({ message: z.string(), fields: z.record(z.string(), z.string()).optional() }),
});

const StreamError = z.object({
  type: z.literal("error"),
  status: z.number(),
  error: z.object({ message: z.string() }),
});

const UNEXPECTED = "The server sent an unexpected response.";

async function request(method: "GET" | "POST", path: string, body: unknown): Promise<Response> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, "Can’t reach the server. Check your connection and try again.");
  }

  if (!response.ok) {
    const error = ErrorBody.safeParse(await response.json().catch(() => null)).data?.error;
    throw new ApiError(
      response.status,
      error?.message ?? `The server could not handle the request (HTTP ${response.status}).`,
      error?.fields,
    );
  }
  return response;
}

export async function api<T extends z.ZodType>(
  method: "GET" | "POST",
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.infer<T>> {
  const response = await request(method, path, body);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError(response.status, UNEXPECTED);
  }
  return parsed.data;
}

function decodeFrame<T extends z.ZodType>(schema: T, frame: string): z.output<T> | undefined {
  let value: unknown;
  try {
    value = JSON.parse(frame.replace(/^data: /, ""));
  } catch {
    return undefined;
  }
  return schema.safeParse(value).data;
}

export async function stream<T extends z.ZodType>(
  path: string,
  body: unknown,
  schema: T,
  onEvent: (event: z.infer<T>) => void,
): Promise<z.infer<T> | undefined> {
  const response = await request("POST", path, body);
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) {
    throw new ApiError(response.status, UNEXPECTED);
  }

  let buffer = "";
  let last: z.infer<T> | undefined;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new ApiError(0, "The connection dropped before the reply finished. Please try again.");
    });
    if (done) {
      return last;
    }
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const failure = decodeFrame(StreamError, frame);
      if (failure) {
        throw new ApiError(failure.status, failure.error.message);
      }
      const event = decodeFrame(schema, frame);
      if (event === undefined) {
        throw new ApiError(response.status, UNEXPECTED);
      }
      last = event;
      onEvent(event);
    }
  }
}
