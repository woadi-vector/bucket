import { createServerFn } from "@tanstack/react-start";
import { getCookie, getRequestUrl } from "@tanstack/react-start/server";
import {
  INVITE_COOKIE,
  getOrCreateSessionId,
  readSessionId,
  requireSessionId,
} from "@/lib/server/session";
import { isPilot, personForSession, personForToken } from "@/lib/server/pilot";
import { getStore } from "@/lib/server/store";
import { createSeededState } from "./persistence";
import type { BucketState } from "./reducer";
import { validatePlan, type BudgetPlan } from "@/lib/budget-plan";
import { applyPlanEdit, applyRefill, stateFromPlan } from "@/lib/budget-state";

/**
 * What the home page needs to know before it renders.
 *
 *   demo      The public app: anyone, seeded history, as judged.
 *   invite    The pilot, for someone without an invite. Nothing is created for them.
 *   setup     The pilot, invited, with no budget yet: the budget builder.
 *   app       The pilot, invited, with a budget: their buckets, refilled if a refill day passed.
 */
export type HomeData =
  | { kind: "demo"; state: BucketState }
  | { kind: "invite" }
  | { kind: "setup"; name: string }
  | { kind: "app"; name: string; state: BucketState };

export const loadHome = createServerFn({ method: "GET" }).handler(async (): Promise<HomeData> => {
  if (!isPilot()) {
    try {
      const sessionId = getOrCreateSessionId();
      const store = getStore();
      const existing = await store.load(sessionId);
      if (existing) return { kind: "demo", state: existing };
      const seeded = createSeededState();
      await store.save(sessionId, seeded);
      return { kind: "demo", state: seeded };
    } catch (error) {
      console.error("[bucket] load failed; serving an unsaved seed", error);
      return { kind: "demo", state: createSeededState() };
    }
  }

  const person = await personForSession(readSessionId());
  if (!person) return { kind: "invite" };

  const store = getStore();
  const existing = await store.load(person.sessionId);
  if (!existing?.budget) return { kind: "setup", name: person.name };

  // Refill on read, the same way PayPal holds are swept on read: the month turns over the
  // first time the person looks after their refill day, with no scheduled job to miss.
  const { state, refills } = applyRefill(existing, new Date());
  if (refills > 0) await store.save(person.sessionId, state);
  return { kind: "app", name: person.name, state };
});

/**
 * Saves a budget: the first one builds the buckets, a later one edits them in place.
 *
 * The plan is checked whole on the server and the buckets are built here, so the amounts that
 * land in storage are the ones this code computed from the plan, not numbers the page sent.
 */
export const saveBudgetPlan = createServerFn({ method: "POST" })
  .inputValidator((data: unknown): BudgetPlan => {
    const plan = validatePlan(data);
    if (!plan) throw new Error("That budget could not be read.");
    return plan;
  })
  .handler(async ({ data }): Promise<BucketState> => {
    const sessionId = await requireSessionId();
    const store = getStore();
    const existing = await store.load(sessionId);
    const next = existing?.budget ? applyPlanEdit(existing, data) : stateFromPlan(data, new Date());
    await store.save(sessionId, next);
    return next;
  });

/**
 * The person's own invite link, to open Bucket on another phone or computer.
 *
 * Only the token's hash is stored, so the link can only come from a device that already opened
 * it. It is returned only when that token belongs to the same person as this session.
 */
export const myInviteLink = createServerFn({ method: "GET" }).handler(
  async (): Promise<string | null> => {
    if (!isPilot()) return null;
    const person = await personForSession(readSessionId());
    const token = getCookie(INVITE_COOKIE);
    if (!person || !token) return null;
    const owner = await personForToken(token);
    if (!owner || owner.sessionId !== person.sessionId) return null;
    return new URL(`/join/${token}`, getRequestUrl()).toString();
  },
);
