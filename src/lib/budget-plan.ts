import {
  SAVINGS_BUCKET_ID,
  type Bucket,
  type BucketIconKey,
  type BucketTag,
} from "@/lib/bucket-store";

/**
 * The budget a person builds, and the buckets it turns into.
 *
 * Bucket started as envelopes: money assigned before it is spent, each envelope for one
 * thing. A pilot user should not have to invent buckets and guess at amounts. They should
 * describe their month the way they already think about it (what comes in, the bills, the
 * everyday needs, the wants, what they save) and get the envelopes from that.
 *
 * Everything here is pure and client-safe. Every dollar figure is computed in code: the
 * monthly income from each paycheck's frequency, what is left to assign, and each bucket's
 * refill. No model is involved anywhere in this file.
 */

export type PayFrequency = "weekly" | "biweekly" | "semimonthly" | "monthly";

/** Paychecks per month, on average. A biweekly paycheck is 26 a year, not 2 a month. */
export const PAYCHECKS_PER_MONTH: Record<PayFrequency, number> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  semimonthly: 2,
  monthly: 1,
};

export const FREQUENCY_LABEL: Record<PayFrequency, string> = {
  weekly: "Every week",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  monthly: "Once a month",
};

export type Income = { id: string; label: string; amount: number; frequency: PayFrequency };

/**
 * One line of the budget.
 *
 *   bill     A fixed amount that leaves on its own: rent, a phone plan, a car payment. All the
 *            bills share one need bucket, because nobody decides at a register whether to pay
 *            the electric bill.
 *   need     Spending that varies but has to happen: groceries, gas, the pharmacy.
 *   want     Spending that is a choice: dining out, shopping, hobbies.
 *   savings  Money set aside on purpose. All of it lands in Savings.
 */
export type LineKind = "bill" | "need" | "want" | "savings";

export type BudgetLine = { id: string; kind: LineKind; name: string; amount: number };

export type Rollover = "keep" | "savings";

export type BudgetPlan = {
  incomes: Income[];
  lines: BudgetLine[];
  /** Day of the month the buckets refill. 1 to 28, so every month has it. */
  refillDay: number;
  /** keep: leftovers stay in their bucket. savings: leftovers move to Savings at refill. */
  rollover: Rollover;
};

/** A plan as stored with the person's state: the plan, what each bucket gets, the last refill. */
export type StoredBudget = {
  plan: BudgetPlan;
  /** Monthly refill per bucket id, in dollars. Savings carries the leftover-to-assign too. */
  allocations: Record<string, number>;
  /** The refill period last applied, as "YYYY-MM" of the month the period started in. */
  lastPeriod: string;
};

export const BILLS_BUCKET_ID = "p-bills";
export const GENERIC_BUCKET_ID = "b5";

const round2 = (n: number) => Math.round(n * 100) / 100;

const finite = (n: unknown): number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;

export function monthlyIncome(incomes: Income[]): number {
  return round2(
    incomes.reduce((s, i) => s + finite(i.amount) * PAYCHECKS_PER_MONTH[i.frequency], 0),
  );
}

export type PlanSummary = {
  income: number;
  bills: number;
  needs: number;
  wants: number;
  savings: number;
  assigned: number;
  /** Income minus everything assigned. Negative means the plan spends more than comes in. */
  left: number;
};

export function summarize(plan: Pick<BudgetPlan, "incomes" | "lines">): PlanSummary {
  const sum = (k: LineKind) =>
    round2(plan.lines.filter((l) => l.kind === k).reduce((s, l) => s + finite(l.amount), 0));
  const income = monthlyIncome(plan.incomes);
  const bills = sum("bill");
  const needs = sum("need");
  const wants = sum("want");
  const savings = sum("savings");
  const assigned = round2(bills + needs + wants + savings);
  return { income, bills, needs, wants, savings, assigned, left: round2(income - assigned) };
}

/** Starting lines a person can tap to add, by kind. Amounts are theirs to fill in. */
export const SUGGESTIONS: Record<Exclude<LineKind, "savings">, string[]> = {
  bill: [
    "Rent or mortgage",
    "Electric",
    "Water",
    "Internet",
    "Phone",
    "Car payment",
    "Car insurance",
    "Health insurance",
    "Childcare",
    "Debt payments",
    "Subscriptions",
  ],
  need: ["Groceries", "Gas", "Household", "Medical", "Kids", "Pets", "Personal care"],
  want: ["Dining out", "Shopping", "Entertainment", "Hobbies", "Gifts", "Coffee", "Travel"],
};

const ICON_WORDS: [RegExp, BucketIconKey][] = [
  [/grocer|food|market/i, "groceries"],
  [/dining|restaurant|takeout|coffee|eat/i, "dining"],
  [/kid|child|school|allowance/i, "kids"],
  [/saving|emergency|fund/i, "savings"],
  [/shop|cloth|gear|hobb|game|fun|gift|entertain/i, "gear"],
];

export function guessIcon(name: string): BucketIconKey {
  for (const [re, key] of ICON_WORDS) if (re.test(name)) return key;
  return "default";
}

const ACCENTS: Record<LineKind | "generic", string[]> = {
  bill: ["oklch(0.92 0.03 240)"],
  need: [
    "oklch(0.92 0.04 145)",
    "oklch(0.92 0.05 35)",
    "oklch(0.92 0.04 110)",
    "oklch(0.92 0.04 180)",
  ],
  want: [
    "oklch(0.93 0.045 65)",
    "oklch(0.93 0.03 280)",
    "oklch(0.93 0.045 330)",
    "oklch(0.93 0.04 20)",
  ],
  savings: ["oklch(0.91 0.05 195)"],
  generic: ["oklch(0.92 0.035 275)"],
};

/** What the plan becomes: the buckets, and what each refills to every month. */
export type PlannedBucket = { bucket: Bucket; monthly: number };

/**
 * Turns a plan into buckets.
 *
 * Bills share one need bucket. Each need and want line gets its own bucket, keyed by the
 * line's id so editing the plan later updates the same bucket rather than making a new one.
 * Savings gets every savings line plus whatever is left unassigned, because money with no job
 * is still the person's money and Savings is the honest place for it. Everything Else is
 * always there at $0: the bucket for purchases that fit nowhere, empty on purpose so going
 * over it is visible rather than funded.
 */
export function planToBuckets(plan: BudgetPlan): PlannedBucket[] {
  const s = summarize(plan);
  const out: PlannedBucket[] = [];
  const counters: Record<string, number> = {};
  const accent = (k: keyof typeof ACCENTS) => {
    const list = ACCENTS[k];
    const i = counters[k] ?? 0;
    counters[k] = i + 1;
    return list[i % list.length];
  };

  if (s.bills > 0) {
    out.push({
      monthly: s.bills,
      bucket: {
        id: BILLS_BUCKET_ID,
        name: "Bills",
        balance: s.bills,
        limit: null,
        ownerType: "self",
        iconKey: "default",
        accent: accent("bill"),
        tag: "need",
      },
    });
  }

  for (const kind of ["need", "want"] as const) {
    for (const line of plan.lines.filter((l) => l.kind === kind)) {
      const amount = round2(finite(line.amount));
      const name = line.name.trim().slice(0, 40) || (kind === "need" ? "Need" : "Want");
      out.push({
        monthly: amount,
        bucket: {
          id: `p-${line.id}`,
          name,
          balance: amount,
          limit: null,
          ownerType: "self",
          iconKey: guessIcon(name),
          accent: accent(kind),
          tag: kind as BucketTag,
        },
      });
    }
  }

  out.push({
    monthly: 0,
    bucket: {
      id: GENERIC_BUCKET_ID,
      name: "Everything Else",
      balance: 0,
      limit: null,
      ownerType: "self",
      iconKey: "default",
      accent: accent("generic"),
    },
  });

  const savings = round2(s.savings + Math.max(s.left, 0));
  out.push({
    monthly: savings,
    bucket: {
      id: SAVINGS_BUCKET_ID,
      name: "Savings",
      balance: savings,
      limit: null,
      ownerType: "self",
      iconKey: "savings",
      accent: accent("savings"),
      tag: "need",
    },
  });

  return out;
}

/**
 * The refill period a date falls in: the month in which the most recent refill day happened.
 * With a refill day of the 15th, June 3 belongs to the period that started May 15.
 */
export function periodOf(date: Date, refillDay: number): string {
  let y = date.getUTCFullYear();
  let m = date.getUTCMonth(); // 0-based
  if (date.getUTCDate() < refillDay) {
    m -= 1;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
  }
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** How many whole periods lie between two "YYYY-MM" keys. Negative if `to` is earlier. */
export function periodsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function clampRefillDay(n: unknown): number {
  const d = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : 1;
  return Math.min(28, Math.max(1, d));
}

// --- Validation of untrusted plans -----------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const FREQS = new Set<PayFrequency>(["weekly", "biweekly", "semimonthly", "monthly"]);
const KINDS = new Set<LineKind>(["bill", "need", "want", "savings"]);
const ID_RE = /^[a-z0-9-]{1,40}$/i;
const MAX_AMOUNT = 1_000_000;

const okAmount = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_AMOUNT;

/**
 * Structural check on a plan from the browser or from storage. A plan that fails is refused
 * whole: a half-read budget would build buckets with the wrong money in them.
 */
export function validatePlan(v: unknown): BudgetPlan | null {
  if (!isObj(v)) return null;
  const { incomes, lines, refillDay, rollover } = v;
  if (!Array.isArray(incomes) || incomes.length > 10) return null;
  if (!Array.isArray(lines) || lines.length > 60) return null;
  for (const i of incomes) {
    if (!isObj(i) || typeof i.id !== "string" || !ID_RE.test(i.id)) return null;
    if (typeof i.label !== "string" || i.label.length > 60) return null;
    if (!okAmount(i.amount) || !FREQS.has(i.frequency as PayFrequency)) return null;
  }
  const ids = new Set<string>();
  for (const l of lines) {
    if (!isObj(l) || typeof l.id !== "string" || !ID_RE.test(l.id) || ids.has(l.id)) return null;
    ids.add(l.id);
    if (typeof l.name !== "string" || l.name.length > 60) return null;
    if (!okAmount(l.amount) || !KINDS.has(l.kind as LineKind)) return null;
  }
  if (rollover !== "keep" && rollover !== "savings") return null;
  return {
    incomes: incomes as Income[],
    lines: lines as BudgetLine[],
    refillDay: clampRefillDay(refillDay),
    rollover,
  };
}

export function validateStoredBudget(v: unknown): StoredBudget | null {
  if (!isObj(v)) return null;
  const plan = validatePlan(v.plan);
  if (!plan) return null;
  if (!isObj(v.allocations)) return null;
  for (const [k, n] of Object.entries(v.allocations)) {
    if (typeof k !== "string" || !okAmount(n)) return null;
  }
  if (typeof v.lastPeriod !== "string" || !/^\d{4}-\d{2}$/.test(v.lastPeriod)) return null;
  return { plan, allocations: v.allocations as Record<string, number>, lastPeriod: v.lastPeriod };
}
