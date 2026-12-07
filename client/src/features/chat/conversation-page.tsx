import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { MessageMarker } from "@/components/agents/message";
import { MessageScroller } from "@/components/agents/message-scroller";
import { PromptInput } from "@/components/agents/prompt-input";
import { BrandMark } from "@/components/brand";
import { ErrorAlert } from "@/components/error-alert";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@/components/motion/alert";
import { Button } from "@/components/motion/button";
import { meQuery } from "@/features/auth/api";
import { ScreenLoader } from "@/features/auth/route-guards";
import { ordersQuery } from "@/features/orders/api";
import { LiveOrderCard } from "@/features/orders/order-card";
import { ScreenHeader } from "@/layout/screen-header";
import { ApiError } from "@/shared/api";
import {
  confirmAction,
  conversationQuery,
  historyQuery,
  rateConversation,
  sendMessage,
  talkToPerson,
} from "./api";
import type { Conversation, ConversationWithMessages, SendProgress } from "./api";
import {
  AssistantMessage,
  ConfirmCard,
  Greeting,
  RatingCard,
  StreamingReply,
  UserMessage,
} from "./thread";

interface ReplyProgress {
  steps: Array<string>;
  text: string;
}

const NO_PROGRESS: ReplyProgress = { steps: [], text: "" };

const SUBTITLE: Record<Conversation["status"], string> = {
  open: "The team can also help",
  handed_off: "A specialist will reply here",
  resolved: "Resolved",
};

function starters(order: string | null): Array<[label: string, message: string]> {
  if (order) {
    return [
      ["Where is it?", `Where is order ${order}?`],
      ["Return an item", `I want to return an item from order ${order}.`],
      ["Cancel it", `Please cancel order ${order}.`],
      ["Refund status", `When will the refund for order ${order} arrive?`],
    ];
  }
  return [
    ["Where is my order?", "Where is my order?"],
    ["Return an item", "I want to return an item."],
    ["Cancel an order", "I want to cancel an order."],
    ["When will my refund arrive?", "When will my refund arrive?"],
  ];
}

export function ConversationPage() {
  const { conversationId } = useParams();
  const id = conversationId === "new" ? undefined : conversationId;
  const [params] = useSearchParams();
  const order = id ? null : params.get("order");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useQuery(meQuery);
  const conversation = useQuery({ ...conversationQuery(id ?? ""), enabled: id !== undefined });
  const [draft, setDraft] = useState(order ? `About order ${order}: ` : "");
  const [animateFrom, setAnimateFrom] = useState<number | null>(id ? null : 0);
  const [progress, setProgress] = useState(NO_PROGRESS);
  if (animateFrom === null && conversation.data) {
    setAnimateFrom(conversation.data.messages.length);
  }

  async function applyResult(result: ConversationWithMessages) {
    const { queryKey } = conversationQuery(result.conversation.id);
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, (old) =>
      old ? { ...result, messages: [...old.messages, ...result.messages] } : result,
    );
    queryClient.setQueryData(historyQuery.queryKey, (old = []) => [
      result.conversation,
      ...old.filter((c) => c.id !== result.conversation.id),
    ]);
  }

  function refreshOnConflict(error: Error) {
    if (error instanceof ApiError && error.status === 409 && id) {
      void queryClient.invalidateQueries({ queryKey: conversationQuery(id).queryKey });
    }
  }

  function onProgress(event: SendProgress) {
    setProgress((current) =>
      event.type === "step"
        ? { steps: [...current.steps, event.label], text: "" }
        : { ...current, text: current.text + event.text },
    );
  }

  const send = useMutation({
    mutationFn: (input: { message: string; conversationId?: string }) =>
      sendMessage(input, onProgress),
    onSuccess: applyResult,
  });
  const confirm = useMutation({
    mutationFn: confirmAction,
    onSuccess: async (result) => {
      await applyResult(result);
      await queryClient.invalidateQueries({ queryKey: ordersQuery.queryKey });
    },
    onError: refreshOnConflict,
  });
  const escalate = useMutation({
    mutationFn: talkToPerson,
    onSuccess: applyResult,
    onError: refreshOnConflict,
  });
  const rate = useMutation({
    mutationFn: rateConversation,
    onSuccess: (updated) => {
      queryClient.setQueryData(conversationQuery(updated.id).queryKey, (old) =>
        old ? { ...old, conversation: updated } : old,
      );
    },
  });

  function submit(message: string) {
    if (send.isPending) {
      return;
    }
    setDraft("");
    setProgress(NO_PROGRESS);
    confirm.reset();
    escalate.reset();
    send.mutate(
      { message, conversationId: id },
      {
        onSuccess: (result) => {
          if (!id) {
            void navigate(`/messages/${result.conversation.id}`, { replace: true });
          }
        },
        onError: () => setDraft((current) => current || message),
      },
    );
  }

  if (conversation.isError) {
    return (
      <>
        <ScreenHeader title="Messages" back="/messages" />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="text-sm text-muted-foreground">{conversation.error.message}</p>
          <Button onClick={() => void navigate("/messages/new")}>Ask a question</Button>
        </div>
      </>
    );
  }

  const data = conversation.data;
  const status = data?.conversation.status ?? "open";
  const messages = data?.messages ?? [];
  const pending = send.isPending ? send.variables.message : null;
  const action = send.isPending ? null : (data?.conversation.pendingAction ?? null);
  const talk = id ? () => escalate.mutate({ conversationId: id }) : undefined;
  const loading = id !== undefined && conversation.isPending;
  const error = send.error ?? confirm.error ?? escalate.error ?? rate.error;

  return (
    <>
      <ScreenHeader
        back="/messages"
        leading={<BrandMark className="size-8 rounded-lg" />}
        title="AI Agent"
        subtitle={SUBTITLE[status]}
        actions={
          talk &&
          status !== "handed_off" && (
            <Button
              variant="secondary"
              size="sm"
              disabled={escalate.isPending}
              onClick={talk}
              className="mr-1 shrink-0"
            >
              Talk to a person
            </Button>
          )
        }
      />

      {loading ? (
        <ScreenLoader />
      ) : (
        <MessageScroller
          className="min-h-0 flex-1"
          label="Conversation"
          busy={send.isPending}
          contentClassName="flex flex-col gap-4 px-4 py-5"
        >
          {!id && (
            <>
              <Greeting name={me.data?.name.split(" ")[0]} />
              {order && (
                <div className="pl-9">
                  <LiveOrderCard number={order} />
                </div>
              )}
              {pending === null && (
                <div className="flex flex-wrap gap-2 pl-9">
                  {starters(order).map(([label, message]) => (
                    <Button key={label} variant="outline" size="sm" onClick={() => submit(message)}>
                      {label}
                    </Button>
                  ))}
                </div>
              )}
            </>
          )}

          {messages.map((message, index) =>
            message.role === "user" ? (
              <UserMessage key={message.id} content={message.content} />
            ) : (
              <AssistantMessage
                key={message.id}
                message={message}
                animateIn={
                  // A reply to the customer has already streamed in, so it shouldn't animate again.
                  index >= (animateFrom ?? messages.length) && messages[index - 1]?.role !== "user"
                }
                onTalkToPerson={
                  message.offerHuman && status === "open" && index === messages.length - 1
                    ? talk
                    : undefined
                }
              />
            ),
          )}

          {pending !== null && <UserMessage content={pending} animateIn />}
          {pending !== null && status !== "handed_off" && (
            <StreamingReply steps={progress.steps} text={progress.text} />
          )}

          {action && id && (
            <ConfirmCard
              action={action}
              busy={confirm.isPending}
              onAnswer={(approve) =>
                confirm.mutate({ conversationId: id, token: action.token, approve })
              }
            />
          )}

          {status === "handed_off" && (
            <Alert variant="info">
              <AlertIcon />
              <AlertContent>
                <AlertTitle>A support specialist has this conversation</AlertTitle>
                <AlertDescription>They’ll reply here. Add any details below.</AlertDescription>
              </AlertContent>
            </Alert>
          )}
          {status === "resolved" && <MessageMarker>Resolved · reply to reopen</MessageMarker>}
          {id && status !== "open" && (
            <RatingCard
              rating={data?.conversation.rating ?? null}
              busy={rate.isPending}
              onRate={(score) => rate.mutate({ conversationId: id, score })}
            />
          )}
        </MessageScroller>
      )}

      <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-background px-3 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {error && (
          <ErrorAlert>
            {error === send.error ? "Your message wasn’t sent. " : ""}
            {error.message}
          </ErrorAlert>
        )}
        <PromptInput
          value={draft}
          onValueChange={setDraft}
          onSubmit={submit}
          loading={send.isPending}
          disabled={loading}
          placeholder={
            status === "handed_off" ? "Add details for the specialist…" : "Message the AI Agent…"
          }
          minRows={1}
          maxRows={5}
          labels={{ label: "Message", send: "Send message", stop: "Sending" }}
        />
      </div>
    </>
  );
}
