import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, api, stream } from "@/shared/api";

const Conversation = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["open", "handed_off", "resolved"]),
  pendingAction: z
    .object({ token: z.string(), summary: z.string(), expiresAt: z.string() })
    .nullable(),
  rating: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Conversation = z.infer<typeof Conversation>;

const Message = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  steps: z.array(z.string()),
  sources: z.array(z.object({ id: z.string(), title: z.string() })),
  orders: z.array(z.string()),
  offerHuman: z.boolean(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof Message>;

const ConversationWithMessages = z.object({
  conversation: Conversation,
  messages: z.array(Message),
});
export type ConversationWithMessages = z.infer<typeof ConversationWithMessages>;

const History = z.object({ conversations: z.array(Conversation) });

export const historyQuery = queryOptions({
  queryKey: ["history"],
  queryFn: async () => (await api("GET", "/chat/history", History)).conversations,
});

export function conversationQuery(id: string) {
  return queryOptions({
    queryKey: ["conversation", id],
    queryFn: () => api("GET", `/chat/history/${encodeURIComponent(id)}`, ConversationWithMessages),
  });
}

const SendEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), label: z.string() }),
  z.object({ type: z.literal("text"), text: z.string() }),
  ConversationWithMessages.extend({ type: z.literal("done") }),
]);
export type SendProgress = Exclude<z.infer<typeof SendEvent>, { type: "done" }>;

export async function sendMessage(
  input: { message: string; conversationId?: string },
  onProgress: (event: SendProgress) => void,
): Promise<ConversationWithMessages> {
  const last = await stream("/chat/send", input, SendEvent, (event) => {
    if (event.type !== "done") {
      onProgress(event);
    }
  });
  if (last?.type !== "done") {
    throw new ApiError(0, "The reply was cut off. Please try again.");
  }
  return { conversation: last.conversation, messages: last.messages };
}

export function confirmAction(input: { conversationId: string; token: string; approve: boolean }) {
  return api("POST", "/chat/confirm", ConversationWithMessages, input);
}

export function talkToPerson(input: { conversationId: string }) {
  return api("POST", "/chat/escalate", ConversationWithMessages, input);
}

export async function rateConversation(input: { conversationId: string; score: number }) {
  return (await api("POST", "/chat/rate", z.object({ conversation: Conversation }), input))
    .conversation;
}

export const STATUS_LABEL: Record<Conversation["status"], string> = {
  open: "Open",
  handed_off: "With a specialist",
  resolved: "Resolved",
};
