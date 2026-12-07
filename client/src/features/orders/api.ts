import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "@/shared/api";

const Order = z.object({
  number: z.string(),
  status: z.enum(["placed", "shipped", "delivered", "cancelled"]),
  placedAt: z.string(),
  estimatedDelivery: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  items: z.array(z.object({ id: z.string(), name: z.string(), price: z.string() })),
  total: z.string(),
  payment: z.string(),
  refunded: z.string().nullable(),
});
export type Order = z.infer<typeof Order>;

export const ordersQuery = queryOptions({
  queryKey: ["orders"],
  queryFn: async () => (await api("GET", "/orders", z.object({ orders: z.array(Order) }))).orders,
});

export function orderQuery(number: string) {
  return queryOptions({
    queryKey: ["orders", number],
    queryFn: async () =>
      (await api("GET", `/orders/${encodeURIComponent(number)}`, z.object({ order: Order }))).order,
  });
}
