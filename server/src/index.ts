import mongoose from "mongoose";
import { createLlm } from "./agent/llm.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { Conversation } from "./models/conversation.ts";
import { Message } from "./models/message.ts";
import { User } from "./models/user.ts";
import { Order } from "./store/orders.ts";

const config = loadConfig();
if (config.jwtSecretGenerated) {
  console.warn(
    "JWT_SECRET is not set: using a random one, so sessions end when the server restarts.",
  );
}
if (!config.ai.configured) {
  console.warn("AI_API_KEY is not set: chat requests will fail with 503.");
}

await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15_000 });
await Promise.all([User.init(), Conversation.init(), Message.init(), Order.init()]);

const server = createApp(config, createLlm(config.ai)).listen(config.port, () => {
  console.info(`API listening on port ${config.port} (${config.env}), AI model ${config.ai.model}`);
});

function shutdown() {
  server.close(() => void mongoose.disconnect().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
