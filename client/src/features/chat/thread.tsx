import { BookOpen, Check, Headset } from "lucide-react";
import { memo } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { Citations } from "@/components/agents/citations";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageHeader,
  MessageTyping,
} from "@/components/agents/message";
import { MessageBubble, MessageBubbleContent } from "@/components/agents/message-bubble";
import { Button } from "@/components/motion/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/motion/card";
import { SlideActionButton } from "@/components/motion/slide-action-button";
import { StarRating } from "@/components/motion/star-rating";
import { LiveOrderCard } from "@/features/orders/order-card";
import type { ChatMessage, Conversation } from "./api";
import { Markdown } from "./markdown";

const RATING_WORDS = ["Terrible", "Bad", "Ok", "Great", "Amazing"];

function AgentAvatar() {
  return (
    <MessageAvatar className="bg-primary text-primary-foreground">
      <Headset />
    </MessageAvatar>
  );
}

function AgentMessage({ children, animateIn }: { children: ReactNode; animateIn?: boolean }) {
  return (
    <Message from="assistant" animateIn={animateIn}>
      <AgentAvatar />
      <MessageContent>
        <MessageHeader>AI Agent</MessageHeader>
        {children}
      </MessageContent>
    </Message>
  );
}

export const UserMessage = memo(function UserMessage({
  content,
  animateIn,
}: {
  content: string;
  animateIn?: boolean;
}) {
  return (
    <Message from="user" animateIn={animateIn}>
      <MessageContent>
        <MessageBubble variant="solid">
          <MessageBubbleContent className="break-words whitespace-pre-wrap">
            {content}
          </MessageBubbleContent>
        </MessageBubble>
      </MessageContent>
    </Message>
  );
});

const isElement = (target: EventTarget | null): target is Element =>
  target !== null && "closest" in target;

function Sources({ sources }: { sources: ChatMessage["sources"] }) {
  const navigate = useNavigate();
  return (
    <div
      className="w-full"
      onClickCapture={(event) => {
        const href = isElement(event.target)
          ? event.target.closest("a[href^='/help/']")?.getAttribute("href")
          : null;
        if (href) {
          event.preventDefault();
          void navigate(href);
        }
      }}
    >
      <Citations
        citations={sources.map((source) => ({
          id: source.id,
          title: source.title,
          domain: "Help Center",
          url: `/help/${source.id}`,
          icon: <BookOpen />,
        }))}
      />
    </div>
  );
}

function Steps({ steps }: { steps: Array<string> }) {
  if (steps.length === 0) {
    return null;
  }
  return (
    <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
      {steps.map((step, index) => (
        <li key={index} className="flex items-center gap-1.5">
          <Check className="size-3.5 text-emerald-600" aria-hidden />
          {step}
        </li>
      ))}
    </ul>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  message,
  animateIn,
  onTalkToPerson,
}: {
  message: ChatMessage;
  animateIn: boolean;
  onTalkToPerson?: () => void;
}) {
  return (
    <AgentMessage animateIn={animateIn}>
      <Steps steps={message.steps} />
      <MessageBubble variant="soft" animateIn={animateIn}>
        <MessageBubbleContent>
          <Markdown content={message.content} />
        </MessageBubbleContent>
      </MessageBubble>
      {message.orders.map((number) => (
        <div key={number} className="w-full max-w-[82%]">
          <LiveOrderCard number={number} />
        </div>
      ))}
      {message.sources.length > 0 && <Sources sources={message.sources} />}
      {onTalkToPerson && (
        <Button variant="outline" size="sm" onClick={onTalkToPerson}>
          Talk to a person
        </Button>
      )}
    </AgentMessage>
  );
});

export function StreamingReply({ steps, text }: { steps: Array<string>; text: string }) {
  return (
    <AgentMessage animateIn>
      <Steps steps={steps} />
      <MessageBubble variant="soft" animateIn>
        <MessageBubbleContent>
          {text ? <Markdown content={text} /> : <MessageTyping label="AI Agent is typing" />}
        </MessageBubbleContent>
      </MessageBubble>
    </AgentMessage>
  );
}

export function Greeting({ name }: { name: string | undefined }) {
  return (
    <AgentMessage>
      <MessageBubble variant="soft">
        <MessageBubbleContent>
          <p>Hi{name ? ` ${name}` : ""}, I’m the AI Agent.</p>
          <p>
            I can track orders, start returns and refunds, and cancel orders. Someone from the team
            can help at any time.
          </p>
        </MessageBubbleContent>
      </MessageBubble>
    </AgentMessage>
  );
}

export function ConfirmCard({
  action,
  busy,
  onAnswer,
}: {
  action: NonNullable<Conversation["pendingAction"]>;
  busy: boolean;
  onAnswer: (approve: boolean) => void;
}) {
  return (
    <Card size="compact" className="gap-4 border-amber-500/40" aria-label="Confirm this action">
      <CardHeader>
        <CardTitle as="h2" className="text-sm">
          Please confirm
        </CardTitle>
        <CardDescription className="text-sm text-foreground">{action.summary}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">This can’t be undone.</p>
        <SlideActionButton
          className="w-full"
          completeLabel="Confirmed"
          labels={{ thumbLabel: "Slide to confirm" }}
          onComplete={() => {
            if (!busy) {
              onAnswer(true);
            }
          }}
        >
          Slide to confirm
        </SlideActionButton>
        <Button variant="outline" size="lg" disabled={busy} onClick={() => onAnswer(false)}>
          Not now
        </Button>
      </CardContent>
    </Card>
  );
}

export function RatingCard({
  rating,
  busy,
  onRate,
}: {
  rating: number | null;
  busy: boolean;
  onRate: (score: number) => void;
}) {
  return (
    <Card variant="muted" size="compact" className="items-center gap-2 text-center">
      <CardTitle as="h2" className="text-sm">
        {rating ? "Thanks for the feedback" : "How would you rate the AI Agent?"}
      </CardTitle>
      <StarRating
        value={rating ?? 0}
        onValueChange={onRate}
        readOnly={rating !== null}
        disabled={busy}
        size={28}
        labels={{ rating: "Rate the AI Agent" }}
      />
      <p className="text-xs text-muted-foreground">
        {rating ? `You rated it ${RATING_WORDS[rating - 1]}` : "1 is terrible, 5 is amazing"}
      </p>
    </Card>
  );
}
