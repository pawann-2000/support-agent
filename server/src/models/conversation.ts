import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import type { PendingAction } from "../agent/gate.ts";

export interface Handoff {
  reason: string;
  intent: string;
  summary?: string;
  proposedAction?: string;
  createdAt: Date;
}

export interface ConversationDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  title: string;
  status: "open" | "handed_off" | "resolved";
  language?: string;
  turns: number;
  failedTools: number;
  negativeStreak: number;
  offeredHuman: boolean;
  pendingAction?: PendingAction;
  handoff?: Handoff;
  resolvedAt?: Date;
  rating?: { score: number; createdAt: Date };
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<ConversationDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    status: { type: String, enum: ["open", "handed_off", "resolved"], default: "open" },
    language: String,
    turns: { type: Number, default: 0 },
    failedTools: { type: Number, default: 0 },
    negativeStreak: { type: Number, default: 0 },
    offeredHuman: { type: Boolean, default: false },
    pendingAction: {
      _id: false,
      type: {
        token: String,
        tool: String,
        args: String,
        summary: String,
        expiresAt: Date,
      },
    },
    handoff: {
      _id: false,
      type: {
        reason: String,
        intent: String,
        summary: String,
        proposedAction: String,
        createdAt: Date,
      },
    },
    resolvedAt: Date,
    rating: { _id: false, type: { score: Number, createdAt: Date } },
  },
  { timestamps: true },
);

conversationSchema.index({ userId: 1, updatedAt: -1 });

export const Conversation = model<ConversationDoc>("Conversation", conversationSchema);

export function toPublicConversation(c: ConversationDoc, now = new Date()) {
  const pending = c.pendingAction;
  return {
    id: c._id.toString(),
    title: c.title,
    status: c.status,
    pendingAction:
      pending && pending.expiresAt > now
        ? {
            token: pending.token,
            summary: pending.summary,
            expiresAt: pending.expiresAt.toISOString(),
          }
        : null,
    rating: c.rating?.score ?? null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

const TITLE_LENGTH = 60;

export function titleFromMessage(message: string): string {
  const firstLine = message.trim().split(/\r?\n/, 1)[0].replaceAll(/\s+/g, " ");
  if (firstLine.length <= TITLE_LENGTH) {
    return firstLine;
  }
  const cut = firstLine.slice(0, TITLE_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > TITLE_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
