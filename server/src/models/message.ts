import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import { z } from "zod";
import type { Trace } from "../agent/agent.ts";
import { decodeJson } from "../agent/tools.ts";
import { ARTICLES, ARTICLE_IDS } from "../store/help-center.ts";
import type { ArticleId } from "../store/help-center.ts";

export interface MessageDoc {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  role: "user" | "assistant";
  content: string;
  trace?: Trace;
  createdAt: Date;
}

const messageSchema = new Schema<MessageDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    trace: Schema.Types.Mixed,
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const Message = model<MessageDoc>("Message", messageSchema);

const ArticleArgs = z.object({ article: z.enum(ARTICLE_IDS) });
const OrderArgs = z.object({ order_number: z.string() });

function lookedUp(trace: Trace | undefined) {
  const sources = new Set<ArticleId>();
  const orders = new Set<string>();
  for (const step of trace?.steps ?? []) {
    if (step.decision.outcome !== "ok") {
      continue;
    }
    const article = decodeJson(ArticleArgs, step.args);
    if (step.tool === "get_help_article" && article.ok) {
      sources.add(article.data.article);
    }
    const order = decodeJson(OrderArgs, step.args);
    const { result } = step.decision;
    const found = typeof result === "object" && result !== null && !("not_found" in result);
    if (step.tool === "get_order" && order.ok && found) {
      orders.add(order.data.order_number);
    }
  }
  return {
    sources: [...sources].map((id) => ({ id, title: ARTICLES[id].title })),
    orders: [...orders],
  };
}

export function toPublicMessage(m: MessageDoc) {
  return {
    id: m._id.toString(),
    role: m.role,
    content: m.content,
    steps: m.trace?.steps.map((step) => step.label) ?? [],
    ...lookedUp(m.trace),
    offerHuman: m.trace?.kind === "turn" && m.trace.offerHuman === true,
    createdAt: m.createdAt.toISOString(),
  };
}
