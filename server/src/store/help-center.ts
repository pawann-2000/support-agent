import { formatMoney } from "./orders.ts";

export const AUTO_REFUND_LIMIT = 200_000;
export const REFUND_CAP_30_DAYS = 500_000;

export const ARTICLE_IDS = [
  "returns",
  "refund-timelines",
  "cancellations",
  "delivery",
  "damaged-or-wrong-item",
  "payments",
  "account-security",
] as const;

export type ArticleId = (typeof ARTICLE_IDS)[number];

export const ARTICLES: Record<ArticleId, { title: string; updated: string; body: string }> = {
  returns: {
    title: "Returns and refunds",
    updated: "2026-11-01",
    body: `Items can be returned within the return window shown on the order, counted from the delivery date: usually 7 days for electronics and 10 days for other items. This includes damaged, defective, wrong or not-as-described items. The assistant can refund one item of up to ${formatMoney(AUTO_REFUND_LIMIT)} after you confirm it; larger refunds, items outside the window and more than ${formatMoney(REFUND_CAP_30_DAYS)} of refunds in 30 days are reviewed by a support specialist. Refunds go back to the original payment method.`,
  },
  "refund-timelines": {
    title: "When refunds arrive",
    updated: "2026-11-01",
    body: "After a refund is issued: UPI within 1 to 3 business days, cards within 5 to 7 business days. Your bank may take longer to show it. If a refund has not arrived after these times, a specialist can trace it.",
  },
  cancellations: {
    title: "Cancelling an order",
    updated: "2026-10-15",
    body: "You can cancel an order until it ships, and the full amount is refunded to the original payment method. Once an order has shipped it cannot be cancelled; you can return it after delivery within the return window.",
  },
  delivery: {
    title: "Delivery and tracking",
    updated: "2026-10-15",
    body: "Each order shows an estimated delivery date and tracking events. Deliveries can arrive up to 2 days after the estimate. If an order is more than 3 days late or tracking shows no movement for 3 days, a specialist opens an investigation with the courier.",
  },
  "damaged-or-wrong-item": {
    title: "Damaged, defective or wrong items",
    updated: "2026-11-01",
    body: `Report it within the item's return window. Items of up to ${formatMoney(AUTO_REFUND_LIMIT)} can be refunded right away without a pickup. For more expensive items a specialist arranges a pickup or replacement.`,
  },
  payments: {
    title: "Payments",
    updated: "2026-09-30",
    body: "If money left your account but no order was created, it is returned automatically within 7 business days. We never ask for your card number, CVV, OTP or password, in chat or on the phone.",
  },
  "account-security": {
    title: "Account security",
    updated: "2026-09-30",
    body: "If you think someone else is using your account, a support specialist will secure it with you. The assistant cannot change account emails, passwords or phone numbers.",
  },
};
