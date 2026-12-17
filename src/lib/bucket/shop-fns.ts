import { createServerFn } from "@tanstack/react-start";
import { requireSessionId } from "@/lib/server/session";
import {
  confirmShop,
  proposeShop,
  runShop,
  type ConfirmFailure,
  type ProposalResult,
  type ShopResult,
} from "@/lib/server/shop";

/**
 * The browser's way to send the shopping agent out. The session cookie decides whose buckets
 * and whose holds; nothing about buckets or money is taken from the request.
 */

export type { ShopResult, ProposalResult, ConfirmFailure };

/** Sandbox demo ceiling. Keeps a stray request from placing an absurd hold. */
const MAX_PRICE_CENTS = 500_00;

function validate(data: unknown): { request: string; maxPriceCents?: number } {
  if (typeof data !== "object" || data === null) throw new Error("Invalid request");
  const { request, maxPriceCents } = data as Record<string, unknown>;
  if (typeof request !== "string" || request.trim().length < 2) {
    throw new Error("Say what to shop for");
  }
  if (
    maxPriceCents !== undefined &&
    (typeof maxPriceCents !== "number" || !Number.isInteger(maxPriceCents) || maxPriceCents <= 0)
  ) {
    throw new Error("maxPriceCents must be a positive whole number of cents");
  }
  return {
    request: request.trim().slice(0, 200),
    maxPriceCents: Math.min(maxPriceCents ?? MAX_PRICE_CENTS, MAX_PRICE_CENTS),
  };
}

export const shopWithAgent = createServerFn({ method: "POST" })
  .inputValidator(validate)
  .handler(async ({ data }): Promise<ShopResult> =>
    runShop({ sessionId: await requireSessionId(), ...data }),
  );

/** Steps 1 to 4: the agent's pick and the other listings, for the person to review. No PayPal. */
export const proposeAgentShop = createServerFn({ method: "POST" })
  .inputValidator(validate)
  .handler(async ({ data }): Promise<ProposalResult> =>
    proposeShop({ sessionId: await requireSessionId(), ...data }),
  );

function validateConfirm(data: unknown): { token: string; productId: string } {
  if (typeof data !== "object" || data === null) throw new Error("Invalid request");
  const { token, productId } = data as Record<string, unknown>;
  if (typeof token !== "string" || token.length < 10 || token.length > 64_000) {
    throw new Error("Invalid proposal");
  }
  if (typeof productId !== "string" || productId.length < 1 || productId.length > 300) {
    throw new Error("Invalid listing");
  }
  return { token, productId };
}

/** The person chose a listing and said buy. The rule still decides capture or hold. */
export const confirmAgentShop = createServerFn({ method: "POST" })
  .inputValidator(validateConfirm)
  .handler(async ({ data }): Promise<ShopResult | ConfirmFailure> =>
    confirmShop({ sessionId: await requireSessionId(), ...data }),
  );
