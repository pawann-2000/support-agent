import { Router } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { handOff, runTurn } from "../agent/agent.ts";
import type { Trace } from "../agent/agent.ts";
import { executeConfirmed } from "../agent/gate.ts";
import type { Llm } from "../agent/llm.ts";
import { redact } from "../agent/redact.ts";
import type { Config } from "../config.ts";
import { currentUserId, requireAuth } from "../auth/session.ts";
import { HttpError, parseBody } from "../http/errors.ts";
import { sendEvent } from "../http/event-stream.ts";
import { chatRateLimit } from "../http/rate-limit.ts";
import { Conversation, titleFromMessage, toPublicConversation } from "../models/conversation.ts";
import { Message, toPublicMessage } from "../models/message.ts";
import type { MessageDoc } from "../models/message.ts";

export const MAX_MESSAGE_LENGTH = 4000;
const CONTEXT_MESSAGES = 20;

const SendBody = z.object({
  message: z
    .string({ error: "Message is required." })
    .trim()
    .min(1, "Message is required.")
    .max(MAX_MESSAGE_LENGTH, `Use at most ${MAX_MESSAGE_LENGTH} characters.`),
  conversationId: z.string().optional(),
});

const ConfirmBody = z.object({
  conversationId: z.string(),
  token: z.string().min(1).max(64),
  approve: z.boolean(),
});

const EscalateBody = z.object({ conversationId: z.string() });

const RateBody = z.object({
  conversationId: z.string(),
  score: z.number().int().min(1).max(5),
});

async function findOwnConversation(userId: string, conversationId: string) {
  const conversation = isValidObjectId(conversationId)
    ? await Conversation.findOne({ _id: conversationId, userId })
    : null;
  if (!conversation) {
    throw new HttpError(404, "conversation_not_found", "That conversation does not exist.");
  }
  return conversation;
}

export function chatRouter(config: Config, llm: Llm): Router {
  const router = Router();
  router.use(requireAuth(config));

  router.post("/send", chatRateLimit(config), async (req, res) => {
    const userId = currentUserId(res);
    const body = parseBody(SendBody, req.body);
    const message = redact(body.message);
    const sentAt = new Date();

    const existing = body.conversationId
      ? await findOwnConversation(userId, body.conversationId)
      : null;
    const conversation =
      existing ?? new Conversation({ userId, title: titleFromMessage(message), createdAt: sentAt });
    const recent = existing
      ? await Message.find({ conversationId: existing._id })
          .sort({ createdAt: -1 })
          .limit(CONTEXT_MESSAGES)
      : [];

    const turn =
      conversation.status === "handed_off"
        ? null
        : await runTurn(
            llm,
            conversation,
            recent.reverse().map((m) => ({ role: m.role, content: m.content })),
            message,
            sentAt,
            (event) => sendEvent(res, event),
          );

    // Strictly after the question, so sorting by time keeps the pair in order.
    const repliedAt = new Date(Math.max(Date.now(), sentAt.getTime() + 1));
    conversation.updatedAt = turn ? repliedAt : sentAt;
    await conversation.save({ timestamps: false });

    const docs: Array<Omit<MessageDoc, "_id">> = [
      { conversationId: conversation._id, role: "user", content: message, createdAt: sentAt },
    ];
    if (turn) {
      docs.push({
        conversationId: conversation._id,
        role: "assistant",
        content: turn.reply,
        trace: turn.trace,
        createdAt: repliedAt,
      });
    }
    const saved = await Message.insertMany(docs);

    sendEvent(res, {
      type: "done",
      conversation: toPublicConversation(conversation),
      messages: saved.map((m) => toPublicMessage(m)),
    });
    res.end();
  });

  router.post("/confirm", chatRateLimit(config), async (req, res) => {
    const userId = currentUserId(res);
    const { conversationId, token, approve } = parseBody(ConfirmBody, req.body);
    await findOwnConversation(userId, conversationId);
    const now = new Date();

    const claimed = await Conversation.findOneAndUpdate(
      {
        _id: conversationId,
        userId,
        "pendingAction.token": token,
        "pendingAction.expiresAt": { $gt: now },
      },
      { $unset: { pendingAction: 1 }, $set: { updatedAt: now } },
      { timestamps: false },
    );
    const action = claimed?.pendingAction;
    if (!claimed || !action) {
      throw new HttpError(
        409,
        "action_expired",
        "This request expired or was already handled. Ask the assistant again if you still need it.",
      );
    }

    const content = approve
      ? await executeConfirmed({ userId, conversationId, now }, action)
      : "Okay, I haven't changed anything.";
    const trace: Trace = { kind: "confirmation", action, approved: approve, steps: [] };
    const reply = await Message.create({
      conversationId: claimed._id,
      role: "assistant",
      content,
      trace,
      createdAt: now,
    });

    claimed.pendingAction = undefined;
    claimed.updatedAt = now;
    res.json({ conversation: toPublicConversation(claimed), messages: [toPublicMessage(reply)] });
  });

  router.post("/escalate", chatRateLimit(config), async (req, res) => {
    const { conversationId } = parseBody(EscalateBody, req.body);
    const conversation = await findOwnConversation(currentUserId(res), conversationId);
    if (conversation.status === "handed_off") {
      throw new HttpError(
        409,
        "already_handed_off",
        "A support specialist already has this conversation.",
      );
    }
    const now = new Date();
    const reason = "Customer asked for a person";
    const content = handOff(conversation, { reason, intent: "talk_to_a_person" }, now);
    conversation.updatedAt = now;
    await conversation.save({ timestamps: false });
    const trace: Trace = { kind: "handoff", reason, steps: [] };
    const reply = await Message.create({
      conversationId: conversation._id,
      role: "assistant",
      content,
      trace,
      createdAt: now,
    });
    res.json({
      conversation: toPublicConversation(conversation, now),
      messages: [toPublicMessage(reply)],
    });
  });

  router.post("/rate", chatRateLimit(config), async (req, res) => {
    const { conversationId, score } = parseBody(RateBody, req.body);
    const conversation = await findOwnConversation(currentUserId(res), conversationId);
    if (conversation.status === "open") {
      throw new HttpError(
        409,
        "not_finished",
        "Conversations can be rated once they are resolved or with a specialist.",
      );
    }
    conversation.rating = { score, createdAt: new Date() };
    await conversation.save({ timestamps: false });
    res.json({ conversation: toPublicConversation(conversation) });
  });

  router.get("/history", async (_req, res) => {
    const conversations = await Conversation.find({ userId: currentUserId(res) }).sort({
      updatedAt: -1,
    });
    res.json({ conversations: conversations.map((c) => toPublicConversation(c)) });
  });

  router.get("/history/:conversationId", async (req, res) => {
    const conversation = await findOwnConversation(currentUserId(res), req.params.conversationId);
    const messages = await Message.find({ conversationId: conversation._id }).sort({
      createdAt: 1,
    });
    res.json({
      conversation: toPublicConversation(conversation),
      messages: messages.map(toPublicMessage),
    });
  });

  return router;
}
