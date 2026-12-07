import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LogOut, Send } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { BrandMark } from "@/components/brand";
import { AnimatedBadge } from "@/components/motion/animated-badge";
import { Button } from "@/components/motion/button";
import {
  CARD_TARGET_CLASS,
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/motion/card";
import { logout, meQuery } from "@/features/auth/api";
import { STATUS_LABEL, historyQuery } from "@/features/chat/api";
import { ordersQuery } from "@/features/orders/api";
import { OrderCard } from "@/features/orders/order-card";
import { timeAgo } from "@/shared/format";

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useQuery(meQuery);
  const orders = useQuery(ordersQuery);
  const history = useQuery(historyQuery);
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(meQuery.queryKey, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== meQuery.queryKey[0],
      });
    },
  });

  const latest = history.data?.[0];
  const firstName = me.data?.name.split(" ")[0];

  return (
    <div className="flex flex-col gap-6 px-4 pt-6 pb-8">
      <div className="flex items-center justify-between">
        <BrandMark />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Sign out"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          <LogOut className="size-5" aria-hidden />
        </Button>
      </div>

      <div>
        <p className="text-[28px] leading-tight font-semibold tracking-tight text-muted-foreground">
          Hi {firstName}
        </p>
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">How can we help?</h1>
      </div>

      <Card size="compact" interactive className="gap-0">
        <CardHeader>
          <CardTitle as="h2" className="text-[15px]">
            <Link to="/messages/new" className={`outline-none ${CARD_TARGET_CLASS}`}>
              Ask a question
            </Link>
          </CardTitle>
          <CardDescription className="text-sm">AI Agent and team can help</CardDescription>
          <CardAction>
            <Send className="size-5 text-primary" aria-hidden />
          </CardAction>
        </CardHeader>
      </Card>

      {latest && (
        <section aria-labelledby="recent-message" className="flex flex-col gap-2">
          <h2 id="recent-message" className="px-1 text-sm font-semibold">
            Recent message
          </h2>
          <Card size="compact" interactive className="gap-0">
            <CardHeader>
              <CardTitle as="h3" className="truncate text-sm">
                <Link to={`/messages/${latest.id}`} className={`outline-none ${CARD_TARGET_CLASS}`}>
                  {latest.title}
                </Link>
              </CardTitle>
              <CardDescription className="text-xs">
                {STATUS_LABEL[latest.status]} · {timeAgo(latest.updatedAt)}
              </CardDescription>
              <CardAction>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </CardAction>
            </CardHeader>
          </Card>
        </section>
      )}

      <section aria-labelledby="recent-orders" className="flex flex-col gap-2">
        <h2 id="recent-orders" className="px-1 text-sm font-semibold">
          Recent orders
        </h2>
        {orders.isPending && (
          <AnimatedBadge status="loading" size="sm" className="self-start">
            Loading orders
          </AnimatedBadge>
        )}
        {orders.isError && (
          <p className="px-1 text-sm text-muted-foreground">Your orders couldn’t be loaded.</p>
        )}
        {orders.data?.length === 0 && (
          <p className="px-1 text-sm text-muted-foreground">No orders yet.</p>
        )}
        {orders.data?.map((order) => (
          <OrderCard
            key={order.number}
            order={order}
            action={
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() =>
                  void navigate(`/messages/new?order=${encodeURIComponent(order.number)}`)
                }
              >
                Get help with this order
              </Button>
            }
          />
        ))}
      </section>
    </div>
  );
}
