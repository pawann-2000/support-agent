import express from "express";
import type { Express } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import type { Llm } from "./agent/llm.ts";
import type { Config } from "./config.ts";
import { errorHandler, notFound } from "./http/errors.ts";
import { authRouter } from "./routes/auth.ts";
import { chatRouter } from "./routes/chat.ts";
import { helpRouter } from "./routes/help.ts";
import { ordersRouter } from "./routes/orders.ts";

export function createApp(config: Config, llm: Llm): Express {
  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.use(helmet());
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (_req, res) => {
    const database = mongoose.connection.readyState === mongoose.ConnectionStates.connected;
    res.status(database ? 200 : 503).json({ database, aiConfigured: llm.configured });
  });

  app.use("/auth", authRouter(config));
  app.use("/chat", chatRouter(config, llm));
  app.use("/help", helpRouter());
  app.use("/orders", ordersRouter(config));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
