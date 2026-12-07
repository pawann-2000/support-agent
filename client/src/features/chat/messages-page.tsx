import { useQuery } from "@tanstack/react-query";
import { ChevronRight, SquarePen } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { AnimatedBadge } from "@/components/motion/animated-badge";
import type { AnimatedBadgeStatus } from "@/components/motion/animated-badge";
import { Button } from "@/components/motion/button";
import { ScreenLoader } from "@/features/auth/route-guards";
import { ScreenHeader } from "@/layout/screen-header";
import { timeAgo } from "@/shared/format";
import { STATUS_LABEL, historyQuery } from "./api";
import type { Conversation } from "./api";

const BADGE: Record<Conversation["status"], AnimatedBadgeStatus> = {
  open: "info",
  handed_off: "warning",
  resolved: "success",
};

export function MessagesPage() {
  const navigate = useNavigate();
  const history = useQuery(historyQuery);
  const newChat = () => void navigate("/messages/new");

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader
        title="Messages"
        actions={
          <Button variant="ghost" size="icon" aria-label="New message" onClick={newChat}>
            <SquarePen className="size-5" aria-hidden />
          </Button>
        }
      />
      {history.isPending && <ScreenLoader />}
      {history.isError && (
        <p className="px-4 py-6 text-sm text-muted-foreground">{history.error.message}</p>
      )}
      {history.data?.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <div>
            <h2 className="text-lg font-semibold">No messages yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Questions about orders, returns and refunds get answered here.
            </p>
          </div>
          <Button onClick={newChat}>Ask a question</Button>
        </div>
      )}
      {history.data && history.data.length > 0 && (
        <ul className="divide-y divide-border">
          {history.data.map((conversation) => (
            <li key={conversation.id}>
              <Link
                to={`/messages/${conversation.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-3 outline-none hover:bg-muted/60 focus-visible:bg-muted"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{conversation.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {timeAgo(conversation.updatedAt)}
                  </p>
                </div>
                <AnimatedBadge status={BADGE[conversation.status]} size="sm" showIcon={false}>
                  {STATUS_LABEL[conversation.status]}
                </AnimatedBadge>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
