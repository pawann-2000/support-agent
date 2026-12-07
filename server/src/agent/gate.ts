import { createHash } from "node:crypto";
import { AUTO_REFUND_LIMIT, REFUND_CAP_30_DAYS } from "../store/help-center.ts";
import { Order, addDays, formatMoney } from "../store/orders.ts";
import type { ToolCall } from "./llm.ts";
import type { Intent } from "./router.ts";
import { TOOLS } from "./tools.ts";
import type { Json, Tool, ToolContext } from "./tools.ts";

const CONFIRMATION_MINUTES = 10;

const ALWAYS_ALLOWED = new Set([
  "list_orders",
  "get_order",
  "get_help_article",
  "escalate_to_human",
]);
const WRITE_TOOL_FOR: Partial<Record<Intent, string>> = {
  cancel_order: "cancel_order",
  return_or_refund: "refund_item",
};

export interface PendingAction {
  token: string;
  tool: string;
  args: string;
  summary: string;
  expiresAt: Date;
}

export type Decision =
  | { outcome: "ok"; result: Json }
  | { outcome: "denied"; reason: string }
  | { outcome: "error"; reason: string }
  | { outcome: "needs_confirmation"; action: PendingAction }
  | { outcome: "escalate"; reason: string; summary?: string; proposedAction?: string };

export function toolsFor(intent: Intent): Array<Tool> {
  return TOOLS.filter((t) => ALWAYS_ALLOWED.has(t.name) || WRITE_TOOL_FOR[intent] === t.name);
}

export async function authorize(
  ctx: ToolContext,
  intent: Intent,
  call: ToolCall,
  actionPending: boolean,
): Promise<{ label: string; args: string; decision: Decision }> {
  const tool = toolsFor(intent).find((t) => t.name === call.name);
  if (!tool) {
    return {
      label: call.name,
      args: call.arguments,
      decision: { outcome: "denied", reason: `${call.name} is not available for this request.` },
    };
  }

  const bound = tool.bind(ctx, call.arguments);
  if (!bound.ok) {
    return {
      label: tool.name,
      args: call.arguments,
      decision: { outcome: "error", reason: `Invalid arguments: ${bound.error}` },
    };
  }

  const { args, action } = bound;
  const decide = async (): Promise<Decision> => {
    if (action.tier === "read") {
      return { outcome: "ok", result: await action.run() };
    }
    if (action.tier === "handoff") {
      return { outcome: "escalate", reason: action.reason, summary: action.summary };
    }
    if (actionPending) {
      return {
        outcome: "denied",
        reason: "Another action is waiting for the customer to confirm or decline. One at a time.",
      };
    }
    const plan = await action.plan();
    if (plan.kind === "deny") {
      return { outcome: "denied", reason: plan.reason };
    }
    const limit = action.tier === "money" ? await moneyLimit(ctx, plan.amount) : null;
    if (limit) {
      return { outcome: "escalate", reason: limit, proposedAction: plan.summary };
    }
    return {
      outcome: "needs_confirmation",
      action: {
        token: confirmationToken(ctx, tool.name, args),
        tool: tool.name,
        args,
        summary: plan.summary,
        expiresAt: new Date(ctx.now.getTime() + CONFIRMATION_MINUTES * 60_000),
      },
    };
  };

  try {
    return { label: action.label, args, decision: await decide() };
  } catch (error) {
    console.error(`Tool ${tool.name} failed:`, error);
    return {
      label: action.label,
      args,
      decision: { outcome: "error", reason: "The system behind this tool is not responding." },
    };
  }
}

export async function executeConfirmed(ctx: ToolContext, pending: PendingAction): Promise<string> {
  const bound = TOOLS.find((t) => t.name === pending.tool)?.bind(ctx, pending.args);
  if (!bound?.ok || (bound.action.tier !== "confirm" && bound.action.tier !== "money")) {
    throw new Error(`Stored action ${pending.tool} can't be executed.`);
  }
  const { action } = bound;
  const plan = await action.plan();
  if (plan.kind === "deny") {
    return `I couldn't do this: ${plan.reason} Nothing was changed.`;
  }
  const limit = action.tier === "money" ? await moneyLimit(ctx, plan.amount) : null;
  if (limit) {
    return `I couldn't do this: ${limit}. Nothing was changed; ask me to connect you with a specialist.`;
  }
  return action.execute(pending.token);
}

async function moneyLimit(ctx: ToolContext, amount: number): Promise<string | null> {
  if (amount > AUTO_REFUND_LIMIT) {
    return `A refund of ${formatMoney(amount)} is over the ${formatMoney(AUTO_REFUND_LIMIT)} automatic limit`;
  }
  const since = addDays(ctx.now, -30);
  const orders = await Order.find({ userId: ctx.userId, "refunds.createdAt": { $gte: since } });
  const recent = orders
    .flatMap((o) => o.refunds)
    .filter((r) => r.itemId !== null && r.createdAt >= since)
    .reduce((sum, r) => sum + r.amount, 0);
  if (recent + amount > REFUND_CAP_30_DAYS) {
    return `Refunds in the last 30 days would go over ${formatMoney(REFUND_CAP_30_DAYS)}`;
  }
  return null;
}

function confirmationToken(ctx: ToolContext, tool: string, args: string): string {
  return createHash("sha256")
    .update(JSON.stringify([ctx.userId, ctx.conversationId, tool, args]))
    .digest("hex")
    .slice(0, 32);
}
