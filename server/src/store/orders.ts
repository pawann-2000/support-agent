import { randomInt } from "node:crypto";
import { Schema, model } from "mongoose";
import type { Types } from "mongoose";

export interface OrderItem {
  id: string;
  name: string;
  seller: string;
  price: number;
  returnDays: number;
}

export interface Refund {
  key: string;
  itemId: string | null;
  amount: number;
  reason: string;
  createdAt: Date;
}

export interface OrderDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  number: string;
  status: "placed" | "shipped" | "delivered" | "cancelled";
  placedAt: Date;
  deliveredAt?: Date;
  cancelledAt?: Date;
  items: Array<OrderItem>;
  payment: string;
  city: string;
  shipment?: {
    carrier: string;
    trackingId: string;
    estimatedDelivery: Date;
    events: Array<{ at: Date; status: string; location: string }>;
  };
  refunds: Array<Refund>;
}

const orderSchema = new Schema<OrderDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    number: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["placed", "shipped", "delivered", "cancelled"],
      required: true,
    },
    placedAt: { type: Date, required: true },
    deliveredAt: Date,
    cancelledAt: Date,
    items: [
      {
        _id: false,
        id: { type: String, required: true },
        name: { type: String, required: true },
        seller: { type: String, required: true },
        price: { type: Number, required: true },
        returnDays: { type: Number, required: true },
      },
    ],
    payment: { type: String, required: true },
    city: { type: String, required: true },
    shipment: {
      _id: false,
      type: {
        carrier: String,
        trackingId: String,
        estimatedDelivery: Date,
        events: [{ _id: false, at: Date, status: String, location: String }],
      },
    },
    refunds: [
      {
        _id: false,
        key: { type: String, required: true },
        itemId: { type: String, default: null },
        amount: { type: Number, required: true },
        reason: { type: String, required: true },
        createdAt: { type: Date, required: true },
      },
    ],
  },
  { versionKey: false },
);

orderSchema.index({ userId: 1, placedAt: -1 });

export const Order = model<OrderDoc>("Order", orderSchema);

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export function formatMoney(paise: number): string {
  return inr.format(paise / 100);
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function orderTotal(order: Pick<OrderDoc, "items">): number {
  return order.items.reduce((sum, item) => sum + item.price, 0);
}

export function returnDeadline(order: OrderDoc, item: OrderItem): Date | null {
  return order.deliveredAt ? addDays(order.deliveredAt, item.returnDays) : null;
}

export function findOwnOrder(userId: string, number: string) {
  return Order.findOne({ userId, number });
}

export function orderSummary(order: OrderDoc) {
  return {
    order_number: order.number,
    status: order.status,
    placed_on: isoDay(order.placedAt),
    items: order.items.map((item) => item.name),
    total: formatMoney(orderTotal(order)),
  };
}

export function orderDetails(order: OrderDoc, now: Date) {
  return {
    ...orderSummary(order),
    delivered_on: order.deliveredAt && isoDay(order.deliveredAt),
    cancelled_on: order.cancelledAt && isoDay(order.cancelledAt),
    payment: order.payment,
    deliver_to_city: order.city,
    items: order.items.map((item) => {
      const deadline = returnDeadline(order, item);
      return {
        item_id: item.id,
        name: item.name,
        seller: item.seller,
        price: formatMoney(item.price),
        return_window_ends: deadline && isoDay(deadline),
        return_window_open: deadline !== null && now <= deadline,
      };
    }),
    shipment: order.shipment && {
      carrier: order.shipment.carrier,
      tracking_id: order.shipment.trackingId,
      estimated_delivery: isoDay(order.shipment.estimatedDelivery),
      events: order.shipment.events.map((e) => `${isoDay(e.at)} ${e.status}, ${e.location}`),
    },
    refunds: order.refunds.map((refund) => ({
      amount: formatMoney(refund.amount),
      for: order.items.find((item) => item.id === refund.itemId)?.name ?? "whole order",
      issued_on: isoDay(refund.createdAt),
    })),
  };
}

function orderNumber(): string {
  return `OD${randomInt(10 ** 11, 10 ** 12)}`;
}

export async function seedDemoOrders(userId: Types.ObjectId, now = new Date()): Promise<void> {
  const ago = (days: number) => addDays(now, -days);
  const shipment = (placed: number, delivered: number | null) => ({
    carrier: "Swift Express",
    trackingId: `SX${randomInt(10 ** 9, 10 ** 10)}`,
    estimatedDelivery: ago(delivered ?? -2),
    events: [
      { at: ago(placed - 1), status: "Shipped", location: "Mumbai hub" },
      { at: ago(placed - 2), status: "In transit", location: "Pune sorting centre" },
      ...(delivered === null
        ? []
        : [{ at: ago(delivered), status: "Delivered", location: "Pune" }]),
    ],
  });

  const cancelledLamp = {
    number: orderNumber(),
    status: "cancelled" as const,
    placedAt: ago(6),
    cancelledAt: ago(5),
    items: [
      { id: "1", name: "LED desk lamp", seller: "BrightHome", price: 89_900, returnDays: 10 },
    ],
  };

  await Order.insertMany([
    {
      userId,
      number: orderNumber(),
      status: "placed",
      placedAt: ago(1),
      items: [
        {
          id: "1",
          name: "Electric kettle, 1.5 L",
          seller: "HomeBasics",
          price: 129_900,
          returnDays: 10,
        },
      ],
      payment: "UPI",
      city: "Pune",
    },
    {
      userId,
      number: orderNumber(),
      status: "shipped",
      placedAt: ago(3),
      items: [
        {
          id: "1",
          name: "Running shoes, size 9",
          seller: "StrideCo",
          price: 249_900,
          returnDays: 10,
        },
      ],
      payment: "Card ending 4242",
      city: "Pune",
      shipment: shipment(3, null),
    },
    {
      userId,
      number: orderNumber(),
      status: "delivered",
      placedAt: ago(6),
      deliveredAt: ago(3),
      items: [
        { id: "1", name: "Wireless earbuds", seller: "SoundNest", price: 149_900, returnDays: 7 },
        { id: "2", name: "Bluetooth speaker", seller: "SoundNest", price: 349_900, returnDays: 7 },
      ],
      payment: "UPI",
      city: "Pune",
      shipment: shipment(6, 3),
    },
    {
      userId,
      number: orderNumber(),
      status: "delivered",
      placedAt: ago(19),
      deliveredAt: ago(16),
      items: [
        {
          id: "1",
          name: "Smartphone, 128 GB",
          seller: "MobileHub",
          price: 1_899_900,
          returnDays: 7,
        },
      ],
      payment: "Card ending 4242",
      city: "Pune",
      shipment: shipment(19, 16),
    },
    {
      userId,
      ...cancelledLamp,
      payment: "UPI",
      city: "Pune",
      refunds: [
        {
          key: `seed-${cancelledLamp.number}`,
          itemId: null,
          amount: orderTotal(cancelledLamp),
          reason: "cancelled",
          createdAt: ago(5),
        },
      ],
    },
  ]);
}
