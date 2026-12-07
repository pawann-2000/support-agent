import type { Response } from "express";

export function sendEvent<T extends { type: string }>(res: Response, event: T): void {
  if (!res.headersSent) {
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    });
  }
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}
