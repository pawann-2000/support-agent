import express, { Router } from "express";
import type { Express } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import type { Llm } from "./agent/llm.ts";
import type { Config } from "./config.ts";
import { clientContentSecurityPolicy, serveClient } from "./http/client.ts";
import { errorHandler, notFound } from "./http/errors.ts";
import { authRouter } from "./routes/auth.ts";
import { chatRouter } from "./routes/chat.ts";
import { helpRouter } from "./routes/help.ts";
import { ordersRouter } from "./routes/orders.ts";

export function createApp(config: Config, llm: Llm): Express {
  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.use(
    helmet(config.clientDir ? { contentSecurityPolicy: clientContentSecurityPolicy } : undefined),
  );
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (_req, res) => {
    const database = mongoose.connection.readyState === mongoose.ConnectionStates.connected;
    res.status(database ? 200 : 503).json({ database, aiConfigured: llm.configured });
  });

  const api = Router();
  api.use("/auth", authRouter(config));
  api.use("/chat", chatRouter(config, llm));
  api.use("/help", helpRouter());
  api.use("/orders", ordersRouter(config));
  api.use(notFound);

  if (config.clientDir) {
    app.use("/api", api);
    serveClient(app, config.clientDir);
  } else {
    app.use(api);
  }
  app.use(errorHandler);
  return app;
}
