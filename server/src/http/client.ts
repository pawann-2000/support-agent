import { existsSync } from "node:fs";
import path from "node:path";
import express from "express";
import type { Express } from "express";
import { notFound } from "./errors.ts";

// The same policy nginx sends in client/nginx/security-headers.conf.
export const clientContentSecurityPolicy = {
  useDefaults: false,
  directives: {
    "default-src": ["'self'"],
    "script-src": ["'self'"],
    "style-src": ["'self'"],
    "img-src": ["'self'", "data:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  },
};

/** Serves the built client, with every other GET answering index.html for its client-side routes. */
export function serveClient(app: Express, clientDir: string): void {
  const root = path.resolve(clientDir);
  if (!existsSync(path.join(root, "index.html"))) {
    throw new Error(`CLIENT_DIR has no index.html: ${root}`);
  }

  // Asset file names carry a content hash, so they never change.
  app.use(
    "/assets",
    express.static(path.join(root, "assets"), { immutable: true, maxAge: "1y" }),
    notFound,
  );
  app.use(express.static(root, { index: false, cacheControl: false }));
  app.get("/{*path}", (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile("index.html", { root });
  });
  app.use(notFound);
}
