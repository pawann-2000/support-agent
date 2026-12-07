import type { ErrorRequestHandler, RequestHandler } from "express";
import type { z } from "zod";
import { sendEvent } from "./event-stream.ts";

interface ErrorBody {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string> | undefined;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function parseBody<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {});
  if (result.success) {
    return result.data;
  }
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    fields[issue.path.join(".") || "body"] ??= issue.message;
  }
  throw new HttpError(400, "validation_failed", "Some fields are invalid.", fields);
}

export const notFound: RequestHandler = (req) => {
  throw new HttpError(404, "not_found", `No route for ${req.method} ${req.path}.`);
};

function isClientError(error: unknown): error is { status: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}

function describe(err: unknown): [status: number, error: ErrorBody] {
  if (err instanceof HttpError) {
    return [err.status, { code: err.code, message: err.message, fields: err.fields }];
  }
  if (isClientError(err)) {
    return [
      err.status,
      { code: "bad_request", message: "The request body is invalid or too large." },
    ];
  }
  console.error(err);
  return [500, { code: "internal_error", message: "Something went wrong on our side." }];
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const [status, error] = describe(err);
  if (res.headersSent) {
    sendEvent(res, { type: "error", status, error });
    res.end();
    return;
  }
  res.status(status).json({ error });
};
