import { DEFAULT_SLEEP_THRESHOLD, SAVINGS_BUCKET_ID } from "@/lib/bucket-store";
import type { BucketState } from "@/lib/bucket/reducer";
import {
  BILLS_BUCKET_ID,
  periodOf,
  periodsBetween,
  planToBuckets,
  type BudgetPlan,
  type StoredBudget,
} from "@/lib/budget-plan";

/**
 * How a budget becomes a person's buckets, how it changes when they edit it, and how the
 * buckets refill each month. Pure: the caller passes the clock in, so every rule here can be
 * checked against a fixed date.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

const allocationsOf = (plan: BudgetPlan): Record<string, number> =>
  Object.fromEntries(planToBuckets(plan).map((p) => [p.bucket.id, p.monthly]));

/** A first budget: fresh buckets at their monthly amounts, no history, the period started. */
export function stateFromPlan(plan: BudgetPlan, now: Date): BucketState {
  const planned = planToBuckets(plan);
  const buckets = planned.map((p) => p.bucket);
  return {
    buckets,
    startingBalances: Object.fromEntries(buckets.map((b) => [b.id, b.balance])),
    transactions: [],
    covers: [],
    pending: [],
    parentRequests: [],
    savedByPause: 0,
    sleepThreshold: DEFAULT_SLEEP_THRESHOLD,
    trip: null,
    budget: {
      plan,
      allocations: allocationsOf(plan),
      lastPeriod: periodOf(now, plan.refillDay),
    },
  };
}

/**
 * The person changed their budget partway through a month.
 *
 * A bucket that stays in the plan keeps everything already spent from it; only the change in
 * its monthly amount is added or taken away now. Raising groceries from $400 to $450 on the
 * 20th gives groceries $50 more this month rather than resetting it to $450 and erasing what
 * was spent. A bucket dropped from the plan is removed only if nothing was ever filed under it;
 * otherwise it stays, with its history, and simply stops refilling.
 */
export function applyPlanEdit(state: BucketState, plan: BudgetPlan): BucketState {
  const old = state.budget?.allocations ?? {};
  const planned = planToBuckets(plan);
  const plannedIds = new Set(planned.map((p) => p.bucket.id));
  const startingBalances = { ...state.startingBalances };

  const used = (id: string) =>
    state.transactions.some((t) => t.bucketId === id) ||
    state.pending.some((p) => p.bucketId === id) ||
    (state.covers ?? []).some((c) => c.fromBucketId === id || c.toBucketId === id);

  const next = planned.map(({ bucket, monthly }) => {
    const existing = state.buckets.find((b) => b.id === bucket.id);
    if (!existing) {
      startingBalances[bucket.id] = bucket.balance;
      return bucket;
    }
    const delta = round2(monthly - (old[bucket.id] ?? 0));
    startingBalances[bucket.id] = round2((startingBalances[bucket.id] ?? existing.balance) + delta);
    return {
      ...existing,
      name: bucket.name,
      tag: bucket.tag,
      iconKey: existing.iconKey === "default" ? bucket.iconKey : existing.iconKey,
      balance: round2(existing.balance + delta),
    };
  });

  // Buckets outside the new plan: ones the person made by hand are kept as they are; ones the
  // old plan made are kept only if they hold history.
  const kept = state.buckets.filter((b) => {
    if (plannedIds.has(b.id)) return false;
    if (!(b.id in old)) return true;
    if (used(b.id) || b.balance < 0) return true;
    delete startingBalances[b.id];
    return false;
  });

  return {
    ...state,
    buckets: [...next, ...kept],
    startingBalances,
    budget: {
      plan,
      allocations: allocationsOf(plan),
      lastPeriod: state.budget?.lastPeriod ?? periodOf(new Date(), plan.refillDay),
    },
  };
}

/**
 * Refills every planned bucket once for each refill day that has passed since the last one.
 *
 * A bucket with money left either keeps it on top of the new month (rollover "keep"), or sends
 * it to Savings and starts the month at its plan (rollover "savings"). A bucket that went
 * negative always carries the shortfall: the new month starts that much lower. Forgiving an
 * overspend at the turn of the month would make the month the thing that pays for it, and the
 * envelope would stop meaning anything.
 *
 * Bills are the exception: they reset to their plan each month, because a bill is paid whether
 * or not anyone logs it, and a Bills bucket that kept its "leftovers" would grow by the rent
 * every month. Only a Bills overspend carries.
 *
 * Savings is refilled with its own amount and receives the swept leftovers. Buckets the person
 * made by hand, outside the plan, are left alone. Each refilled bucket's starting balance moves
 * to its new balance, so the bars show this month's spending and not last month's.
 */
export function applyRefill(
  state: BucketState,
  now: Date,
): { state: BucketState; refills: number } {
  const budget: StoredBudget | undefined = state.budget;
  if (!budget) return { state, refills: 0 };
  const current = periodOf(now, budget.plan.refillDay);
  const due = Math.min(periodsBetween(budget.lastPeriod, current), 12);
  if (due <= 0) return { state, refills: 0 };

  let buckets = state.buckets.map((b) => ({ ...b }));
  for (let i = 0; i < due; i++) {
    let swept = 0;
    buckets = buckets.map((b) => {
      if (!(b.id in budget.allocations) || b.id === SAVINGS_BUCKET_ID) return b;
      const add = budget.allocations[b.id];
      const left = b.balance;
      // Bills leave on their own, and nobody logs the rent. Whatever the Bills bucket still
      // shows was paid, so it is neither kept nor swept; only an overspend carries.
      if (b.id === BILLS_BUCKET_ID) return { ...b, balance: round2(add + Math.min(left, 0)) };
      if (left > 0 && budget.plan.rollover === "savings") {
        swept += left;
        return { ...b, balance: round2(add) };
      }
      return { ...b, balance: round2(left + add) };
    });
    buckets = buckets.map((b) =>
      b.id === SAVINGS_BUCKET_ID && b.id in budget.allocations
        ? { ...b, balance: round2(b.balance + budget.allocations[b.id] + swept) }
        : b,
    );
  }

  const startingBalances = { ...state.startingBalances };
  for (const b of buckets) if (b.id in budget.allocations) startingBalances[b.id] = b.balance;

  return {
    state: { ...state, buckets, startingBalances, budget: { ...budget, lastPeriod: current } },
    refills: due,
  };
}
