import { Router } from "express";
import { currentUserId, requireAuth } from "../auth/session.ts";
import type { Config } from "../config.ts";
import { HttpError } from "../http/errors.ts";
import { Order, findOwnOrder, formatMoney, orderTotal } from "../store/orders.ts";
import type { OrderDoc } from "../store/orders.ts";

function toPublicOrder(order: OrderDoc) {
  const refunded = order.refunds.reduce((sum, refund) => sum + refund.amount, 0);
  return {
    number: order.number,
    status: order.status,
    placedAt: order.placedAt.toISOString(),
    estimatedDelivery:
      order.status === "shipped" ? (order.shipment?.estimatedDelivery.toISOString() ?? null) : null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      price: formatMoney(item.price),
    })),
    total: formatMoney(orderTotal(order)),
    payment: order.payment,
    refunded: refunded > 0 ? formatMoney(refunded) : null,
  };
}

export function ordersRouter(config: Config): Router {
  const router = Router();
  router.use(requireAuth(config));

  router.get("/", async (_req, res) => {
    const orders = await Order.find({ userId: currentUserId(res) })
      .sort({ placedAt: -1 })
      .limit(10);
    res.json({ orders: orders.map(toPublicOrder) });
  });

  router.get("/:number", async (req, res) => {
    const order = await findOwnOrder(currentUserId(res), req.params.number);
    if (!order) {
      throw new HttpError(404, "order_not_found", "That order does not exist.");
    }
    res.json({ order: toPublicOrder(order) });
  });

  return router;
}
