import { useQuery } from "@tanstack/react-query";
import { Package } from "lucide-react";
import type { ReactNode } from "react";
import { AnimatedBadge } from "@/components/motion/animated-badge";
import type { AnimatedBadgeStatus } from "@/components/motion/animated-badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/motion/card";
import { shortDate } from "@/shared/format";
import { orderQuery } from "./api";
import type { Order } from "./api";

const STATUS: Record<Order["status"], { label: string; badge: AnimatedBadgeStatus }> = {
  placed: { label: "Placed", badge: "info" },
  shipped: { label: "On the way", badge: "info" },
  delivered: { label: "Delivered", badge: "success" },
  cancelled: { label: "Cancelled", badge: "neutral" },
};

function statusLine(order: Order): string {
  switch (order.status) {
    case "placed":
      return `Ordered ${shortDate(order.placedAt)}`;
    case "shipped":
      return order.estimatedDelivery
        ? `Arriving by ${shortDate(order.estimatedDelivery)}`
        : "On the way";
    case "delivered":
      return `Delivered ${shortDate(order.deliveredAt ?? order.placedAt)}`;
    case "cancelled":
      return order.refunded ? `Cancelled · ${order.refunded} refunded` : "Cancelled";
  }
}

export function OrderCard({ order, action }: { order: Order; action?: ReactNode }) {
  const status = STATUS[order.status];
  return (
    <Card size="compact" className="gap-3">
      <CardHeader>
        <CardTitle as="h3" className="flex items-start gap-2 text-sm leading-5">
          <Package className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="line-clamp-2">{order.items.map((item) => item.name).join(", ")}</span>
        </CardTitle>
        <CardDescription className="pl-6 text-xs">{statusLine(order)}</CardDescription>
        <CardAction>
          <AnimatedBadge status={status.badge} size="sm" showIcon={false}>
            {status.label}
          </AnimatedBadge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex items-center justify-between pl-10 text-xs text-muted-foreground">
        <span>{order.number}</span>
        <span className="font-medium text-foreground tabular-nums">{order.total}</span>
      </CardContent>
      {action && <CardFooter>{action}</CardFooter>}
    </Card>
  );
}

export function LiveOrderCard({ number }: { number: string }) {
  const order = useQuery(orderQuery(number));
  return order.data ? <OrderCard order={order.data} /> : null;
}
