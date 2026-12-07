import { z } from "zod";
import { ARTICLES, ARTICLE_IDS } from "../store/help-center.ts";
import {
  Order,
  findOwnOrder,
  formatMoney,
  isoDay,
  orderDetails,
  orderSummary,
  orderTotal,
  returnDeadline,
} from "../store/orders.ts";
import type { ToolSpec } from "./llm.ts";

export interface ToolContext {
  userId: string;
  conversationId: string;
  now: Date;
}

export type Plan =
  | { kind: "deny"; reason: string }
  | { kind: "confirm"; summary: string; amount: number };

export type Json =
  | string
  | number
  | boolean
  | null
  | undefined
  | Array<Json>
  | { [key: string]: Json };

export type Action =
  | { tier: "read"; label: string; run: () => Promise<Json> }
  | {
      tier: "confirm" | "money";
      label: string;
      plan: () => Promise<Plan>;
      execute: (key: string) => Promise<string>;
    }
  | { tier: "handoff"; label: string; reason: string; summary: string };

export interface Tool {
  name: string;
  spec: ToolSpec;
  bind(
    ctx: ToolContext,
    json: string,
  ): { ok: true; args: string; action: Action } | { ok: false; error: string };
}

export function decodeJson<T extends z.ZodType>(
  schema: T,
  text: string,
): { ok: true; data: z.output<T> } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "The arguments are not valid JSON." };
  }
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, error: z.prettifyError(parsed.error) };
}

function tool<S extends z.ZodType>(def: {
  name: string;
  description: string;
  args: S;
  bind: (ctx: ToolContext, args: z.infer<S>) => Action;
}): Tool {
  const { $schema: _, ...parameters } = z.toJSONSchema(def.args);
  return {
    name: def.name,
    spec: {
      type: "function",
      function: { name: def.name, description: def.description, parameters },
    },
    bind(ctx, json) {
      const parsed = decodeJson(def.args, json);
      return parsed.ok
        ? { ok: true, args: JSON.stringify(parsed.data), action: def.bind(ctx, parsed.data) }
        : parsed;
    },
  };
}

const NOT_FOUND = "There is no order with that number on this customer's account.";
const deny = (reason: string): Plan => ({ kind: "deny", reason });

const OrderNumber = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^OD\d{12}$/, "Order numbers look like OD123456789012.")
  .describe("Order number, e.g. OD123456789012. Use list_orders if you don't have it.");

export const TOOLS: Array<Tool> = [
  tool({
    name: "list_orders",
    description: "List the customer's 10 most recent orders with status, items and total.",
    args: z.object({}),
    bind: (ctx) => ({
      tier: "read",
      label: "Checked your recent orders",
      run: async () => {
        const orders = await Order.find({ userId: ctx.userId }).sort({ placedAt: -1 }).limit(10);
        return { orders: orders.map(orderSummary) };
      },
    }),
  }),

  tool({
    name: "get_order",
    description:
      "Get one order: items with item_id and return window, payment, tracking events and refunds issued.",
    args: z.object({ order_number: OrderNumber }),
    bind: (ctx, { order_number }) => ({
      tier: "read",
      label: `Looked up order ${order_number}`,
      run: async () => {
        const order = await findOwnOrder(ctx.userId, order_number);
        return order ? orderDetails(order, ctx.now) : { not_found: NOT_FOUND };
      },
    }),
  }),

  tool({
    name: "get_help_article",
    description: `Read a help-center article. Policies come only from these articles. Articles: ${ARTICLE_IDS.map((id) => `${id} (${ARTICLES[id].title})`).join(", ")}.`,
    args: z.object({ article: z.enum(ARTICLE_IDS) }),
    bind: (_ctx, { article }) => ({
      tier: "read",
      label: `Read “${ARTICLES[article].title}”`,
      run: async () => ARTICLES[article],
    }),
  }),

  tool({
    name: "cancel_order",
    description:
      "Ask to cancel an order that hasn't shipped. The customer must press Confirm before anything changes.",
    args: z.object({ order_number: OrderNumber }),
    bind: (ctx, { order_number }) => ({
      tier: "confirm",
      label: `Checked whether order ${order_number} can be cancelled`,
      plan: async () => {
        const order = await findOwnOrder(ctx.userId, order_number);
        if (!order) {
          return deny(NOT_FOUND);
        }
        if (order.status === "cancelled") {
          return deny("This order is already cancelled.");
        }
        if (order.status !== "placed") {
          return deny(
            `This order is ${order.status}, so it can't be cancelled. It can be returned after delivery, within the return window.`,
          );
        }
        const total = orderTotal(order);
        return {
          kind: "confirm",
          amount: total,
          summary: `Cancel order ${order.number} (${order.items.map((i) => i.name).join(", ")}) and refund ${formatMoney(total)} to ${order.payment}.`,
        };
      },
      execute: async (key) => {
        const order = await findOwnOrder(ctx.userId, order_number);
        if (!order) {
          return "I couldn't find this order any more. Nothing was changed.";
        }
        const done = `Done: order ${order.number} is cancelled, and ${formatMoney(orderTotal(order))} is being refunded to ${order.payment}. “When refunds arrive” in the help center explains the timing.`;
        if (order.refunds.some((r) => r.key === key)) {
          return done;
        }
        const updated = await Order.findOneAndUpdate(
          { _id: order._id, status: "placed" },
          {
            $set: { status: "cancelled", cancelledAt: ctx.now },
            $push: {
              refunds: {
                key,
                itemId: null,
                amount: orderTotal(order),
                reason: "cancelled",
                createdAt: ctx.now,
              },
            },
          },
        );
        return updated
          ? done
          : "I couldn't cancel this order because it changed in the meantime. Nothing was changed.";
      },
    }),
  }),

  tool({
    name: "refund_item",
    description:
      "Ask to refund one delivered item (amount comes from the order). The customer must press Confirm before anything changes.",
    args: z.object({
      order_number: OrderNumber,
      item_id: z.string().max(10).describe("item_id from get_order."),
      reason: z.enum([
        "damaged",
        "defective",
        "wrong_item",
        "not_as_described",
        "no_longer_needed",
      ]),
    }),
    bind: (ctx, { order_number, item_id, reason }) => ({
      tier: "money",
      label: `Checked a refund for order ${order_number}`,
      plan: async () => {
        const order = await findOwnOrder(ctx.userId, order_number);
        const item = order?.items.find((i) => i.id === item_id);
        if (!order) {
          return deny(NOT_FOUND);
        }
        if (!item) {
          return deny("That item_id isn't in this order. Call get_order to see the items.");
        }
        if (order.status !== "delivered") {
          return deny(`Only delivered items can be refunded; this order is ${order.status}.`);
        }
        if (order.refunds.some((r) => r.itemId === item.id)) {
          return deny("This item has already been refunded.");
        }
        const deadline = returnDeadline(order, item);
        if (!deadline || ctx.now > deadline) {
          return deny(`The return window for this item ended on ${deadline && isoDay(deadline)}.`);
        }
        return {
          kind: "confirm",
          amount: item.price,
          summary: `Refund ${formatMoney(item.price)} for “${item.name}” (order ${order.number}) to ${order.payment}.`,
        };
      },
      execute: async (key) => {
        const order = await findOwnOrder(ctx.userId, order_number);
        const item = order?.items.find((i) => i.id === item_id);
        const done = (o: { number: string; payment: string }, i: { name: string; price: number }) =>
          `Done: ${formatMoney(i.price)} for “${i.name}” (order ${o.number}) is being refunded to ${o.payment}. Reference ${key.slice(0, 8).toUpperCase()}.`;
        if (!order || !item) {
          return "I couldn't find this item any more. Nothing was refunded.";
        }
        if (order.refunds.some((r) => r.key === key)) {
          return done(order, item);
        }
        const updated = await Order.findOneAndUpdate(
          {
            _id: order._id,
            status: "delivered",
            refunds: { $not: { $elemMatch: { itemId: item.id } } },
          },
          {
            $push: {
              refunds: { key, itemId: item.id, amount: item.price, reason, createdAt: ctx.now },
            },
          },
        );
        return updated
          ? done(order, item)
          : "I couldn't refund this item because it changed in the meantime. Nothing was refunded.";
      },
    }),
  }),

  tool({
    name: "escalate_to_human",
    description:
      "Hand the conversation to a support specialist when the customer needs something you can't do or you are unsure.",
    args: z.object({
      reason: z.string().min(1).max(200),
      summary: z
        .string()
        .min(1)
        .max(1000)
        .describe("For the specialist: what the customer needs and what you found."),
    }),
    bind: (_ctx, { reason, summary }) => ({
      tier: "handoff",
      label: "Asked a support specialist to take over",
      reason,
      summary,
    }),
  }),
];
