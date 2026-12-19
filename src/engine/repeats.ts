import type { HistoricalPurchase } from "./types";

/**
 * Finding the same kind of thing bought before, so a "need" can be weighed against how often
 * this person has called that kind of thing a need.
 *
 * The verdict model already sees recent purchases, but only the last dozen, and it has to
 * notice the pattern itself. Someone who buys shoes every few weeks and calls each pair a
 * need has their earlier pairs scrolled out of view by groceries and gas. This module finds
 * them in code, counts them, and hands the model a plain sentence with the numbers, so the
 * judgement rests on a count and not on the model's memory of a list.
 *
 * Everyday consumables are left alone on purpose. Buying groceries every week is what
 * groceries are; questioning it would be friction on exactly the purchases a budget exists to
 * protect, and it is how people learn to ignore the questions that matter.
 */

type Category = { name: string; consumable: boolean; words: string[] };

/**
 * A small hand-written vocabulary. Order matters: the first category with a matching word
 * wins, so specific categories sit above broad ones.
 */
const CATEGORIES: Category[] = [
  // Consumables: repeats are normal, never flagged.
  {
    name: "groceries",
    consumable: true,
    words: [
      "grocery",
      "groceries",
      "kroger",
      "publix",
      "aldi",
      "walmart grocery",
      "food lion",
      "whole foods",
      "trader joe",
      "milk",
      "bread",
      "eggs",
      "produce",
    ],
  },
  {
    name: "fuel",
    consumable: true,
    words: ["gas", "fuel", "gasoline", "diesel", "shell", "exxon", "chevron", "bp", "marathon"],
  },
  {
    name: "medicine",
    consumable: true,
    words: [
      "pharmacy",
      "prescription",
      "rx",
      "medicine",
      "medication",
      "cvs",
      "walgreens",
      "doctor",
      "copay",
    ],
  },
  {
    name: "bills",
    consumable: true,
    words: [
      "rent",
      "mortgage",
      "electric",
      "water bill",
      "utility",
      "internet",
      "phone bill",
      "insurance",
    ],
  },
  {
    name: "household basics",
    consumable: true,
    words: ["toilet paper", "paper towels", "detergent", "soap", "toothpaste", "diapers"],
  },
  {
    name: "transit",
    consumable: true,
    words: ["bus", "train", "metro", "parking", "toll", "uber", "lyft"],
  },
  // Durable goods: a third "need" in a few months is worth one question.
  {
    name: "shoes",
    consumable: false,
    words: [
      "shoe",
      "shoes",
      "sneaker",
      "sneakers",
      "boots",
      "boot",
      "cleats",
      "sandals",
      "heels",
      "loafers",
      "jordans",
      "pegasus",
      "air max",
    ],
  },
  {
    name: "clothes",
    consumable: false,
    words: [
      "shirt",
      "jeans",
      "pants",
      "jacket",
      "hoodie",
      "dress",
      "sweater",
      "coat",
      "leggings",
      "clothes",
      "clothing",
      "outfit",
    ],
  },
  {
    name: "bags",
    consumable: false,
    words: ["purse", "handbag", "backpack", "bag", "wallet", "tote"],
  },
  {
    name: "phones and tech",
    consumable: false,
    words: [
      "phone",
      "iphone",
      "android",
      "laptop",
      "tablet",
      "ipad",
      "headphones",
      "earbuds",
      "airpods",
      "charger",
      "smartwatch",
      "watch",
      "console",
      "controller",
      "monitor",
      "keyboard",
      "camera",
    ],
  },
  {
    name: "games",
    consumable: false,
    words: ["game", "games", "playstation", "xbox", "nintendo", "steam"],
  },
  {
    name: "collectibles",
    consumable: false,
    words: ["cards", "card pack", "booster", "figure", "funko", "lego", "collectible", "vinyl"],
  },
  {
    name: "makeup and beauty",
    consumable: false,
    words: ["makeup", "lipstick", "mascara", "foundation", "skincare", "serum", "perfume", "nails"],
  },
  {
    name: "home decor",
    consumable: false,
    words: ["decor", "candle", "pillow", "rug", "lamp", "art print", "throw blanket"],
  },
  {
    name: "tools",
    consumable: false,
    words: ["drill", "tool", "tools", "saw", "wrench"],
  },
];

/** Words too common to tie two labels together on their own. */
const STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "for",
  "new",
  "my",
  "of",
  "to",
  "from",
  "at",
  "on",
  "with",
  "pair",
  "set",
  "pack",
  "store",
  "shop",
  "online",
  "order",
  "amazon",
  "target",
  "walmart",
]);

const normalise = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

export function categorize(label: string): Category | null {
  const text = normalise(label);
  for (const c of CATEGORIES) {
    if (c.words.some((w) => text.includes(` ${w} `))) return c;
  }
  return null;
}

/** Content words of a label, for matching labels no category covers. */
function keywords(label: string): string[] {
  return normalise(label)
    .trim()
    .split(" ")
    .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w));
}

/** Two labels name the same kind of thing: same category, or a shared content word. */
export function sameKind(a: string, b: string): boolean {
  const ca = categorize(a);
  const cb = categorize(b);
  if (ca && cb) return ca.name === cb.name;
  const kb = new Set(keywords(b));
  return keywords(a).some((w) => kb.has(w));
}

export const REPEAT_WINDOW_DAYS = 120;
/** Earlier "need" purchases of the same kind before the next one is questioned. */
export const REPEAT_NEEDS_THRESHOLD = 2;

export type RepeatPattern = {
  kind: string;
  windowDays: number;
  /** Earlier purchases of the same kind inside the window, newest first. */
  matches: HistoricalPurchase[];
  /** How many of those the person called a need. */
  needCount: number;
};

/**
 * The repeat pattern for a purchase, or null when there is nothing worth saying: a
 * consumable, too few earlier matches, or a want (a want is weighed on its own terms).
 */
export function findRepeatPattern(
  purchase: { label: string; intent: "want" | "need" },
  history: HistoricalPurchase[],
  now: number = Date.now(),
): RepeatPattern | null {
  if (purchase.intent !== "need") return null;
  const category = categorize(purchase.label);
  if (category?.consumable) return null;

  const since = now - REPEAT_WINDOW_DAYS * 86_400_000;
  const matches = history
    .filter((h) => h.timestamp >= since && h.timestamp <= now && sameKind(purchase.label, h.label))
    .sort((a, b) => b.timestamp - a.timestamp);
  const needCount = matches.filter((m) => m.intent === "need").length;
  if (needCount < REPEAT_NEEDS_THRESHOLD) return null;

  return {
    kind: category?.name ?? keywords(purchase.label)[0] ?? purchase.label,
    windowDays: REPEAT_WINDOW_DAYS,
    matches,
    needCount,
  };
}

const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;

/** The sentence the verdict model is given. Facts only; the model decides what they mean. */
export function describeRepeatPattern(p: RepeatPattern, now: number = Date.now()): string {
  const list = p.matches
    .slice(0, 6)
    .map((m) => {
      const days = Math.max(0, Math.round((now - m.timestamp) / 86_400_000));
      return `${m.label} ${money(m.amount)} ${days} days ago (called a ${m.intent})`;
    })
    .join("; ");
  return (
    `Counted in code, not by you: in the last ${p.windowDays} days they made ${p.matches.length} ` +
    `earlier purchase${p.matches.length === 1 ? "" : "s"} of ${p.kind} and called ${p.needCount} of them a need: ${list}. ` +
    `Weigh whether this one is a need or a repeat of something they already have.`
  );
}

/**
 * The history to send with a verdict: the most recent purchases, plus older ones of the same
 * kind as the purchase being judged, so a pattern older than the recent slice is not lost.
 */
export function historyForVerdict<T extends { label: string; timestamp: number }>(
  label: string,
  transactions: T[],
  recent = 20,
  max = 50,
): T[] {
  const head = transactions.slice(0, recent);
  const older = transactions.slice(recent).filter((t) => sameKind(label, t.label));
  return [...head, ...older].slice(0, max);
}
