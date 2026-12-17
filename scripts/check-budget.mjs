#!/usr/bin/env node
/**
 * Budget checks: the arithmetic that turns a person's budget into buckets, edits it, and
 * refills it each month. No network, no keys.
 *
 * These are the numbers a pilot user will live inside. A refill that drops an overspend, or an
 * edit that resets a half-spent bucket, would be silent: the page would still look fine. So each
 * rule the budget makes is pinned here with a fixed date.
 *
 *   npm run check:budget
 *
 * Exit code 1 means a failure.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

globalThis.fetch = async (url) => {
  throw new Error(`check-budget: network call blocked (${String(url)})`);
};

async function load(entry) {
  const out = await build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    logLevel: "error",
    alias: { "@": resolve("src") },
  });
  const dir = mkdtempSync(join(tmpdir(), "bucket-budget-"));
  const file = join(dir, "m.mjs");
  writeFileSync(file, out.outputFiles[0].contents);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const plan = await load("src/lib/budget-plan.ts");
const st = await load("src/lib/budget-state.ts");
const persist = await load("src/lib/bucket/persistence.ts");

let failures = 0;
const check = (name, cond, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!cond) failures++;
};
const close = (a, b) => Math.abs(a - b) < 0.005;
const bal = (state, id) => state.buckets.find((b) => b.id === id)?.balance;

// --- Income ---------------------------------------------------------------------------------

check(
  "a biweekly paycheck is 26 a year, not 2 a month",
  close(plan.monthlyIncome([{ id: "a", label: "", amount: 1500, frequency: "biweekly" }]), 3250),
);
check(
  "a weekly paycheck averages 52 / 12 a month",
  close(plan.monthlyIncome([{ id: "a", label: "", amount: 500, frequency: "weekly" }]), 2166.67),
);
check(
  "incomes add, and a negative or missing amount counts as nothing",
  close(
    plan.monthlyIncome([
      { id: "a", label: "", amount: 2000, frequency: "monthly" },
      { id: "b", label: "", amount: 400, frequency: "semimonthly" },
      { id: "c", label: "", amount: -50, frequency: "monthly" },
      { id: "d", label: "", amount: Number.NaN, frequency: "monthly" },
    ]),
    2800,
  ),
);

// --- A plan and its buckets -----------------------------------------------------------------

const base = {
  incomes: [{ id: "pay", label: "Paycheck", amount: 1500, frequency: "biweekly" }], // 3250
  lines: [
    { id: "rent", kind: "bill", name: "Rent", amount: 1200 },
    { id: "phone", kind: "bill", name: "Phone", amount: 80 },
    { id: "groc", kind: "need", name: "Groceries", amount: 400 },
    { id: "gas", kind: "need", name: "Gas", amount: 150 },
    { id: "dine", kind: "want", name: "Dining out", amount: 200 },
    { id: "shop", kind: "want", name: "Shopping", amount: 120 },
    { id: "save", kind: "savings", name: "Savings", amount: 300 },
  ],
  refillDay: 1,
  rollover: "keep",
};

const s = plan.summarize(base);
check(
  "the summary adds each kind",
  s.bills === 1280 && s.needs === 550 && s.wants === 320 && s.savings === 300,
  JSON.stringify(s),
);
check("left to assign is income minus everything assigned", close(s.left, 800), String(s.left));

const planned = plan.planToBuckets(base);
const byId = Object.fromEntries(planned.map((p) => [p.bucket.id, p]));
check(
  "all the bills share one need bucket",
  byId["p-bills"]?.monthly === 1280 && byId["p-bills"].bucket.tag === "need",
);
check(
  "a need line becomes a need bucket",
  byId["p-groc"]?.bucket.tag === "need" && byId["p-groc"].monthly === 400,
);
check(
  "a want line becomes a want bucket",
  byId["p-dine"]?.bucket.tag === "want" && byId["p-dine"].monthly === 200,
);
check("Everything Else is there at $0", byId.b5?.monthly === 0 && byId.b5.bucket.balance === 0);
check(
  "Savings gets the savings lines plus everything unassigned",
  close(byId.b4?.monthly, 1100),
  String(byId.b4?.monthly),
);
check(
  "every dollar of income lands in a bucket",
  close(
    planned.reduce((t, p) => t + p.monthly, 0),
    s.income,
  ),
);

const over = {
  ...base,
  lines: [...base.lines, { id: "car", kind: "bill", name: "Car", amount: 1000 }],
};
const overPlanned = plan.planToBuckets(over);
check(
  "an over-assigned plan never puts a negative in Savings",
  overPlanned.find((p) => p.bucket.id === "b4").monthly === 300,
);
check(
  "a plan with no bills makes no Bills bucket",
  !plan
    .planToBuckets({ ...base, lines: base.lines.filter((l) => l.kind !== "bill") })
    .some((p) => p.bucket.id === "p-bills"),
);
check(
  "icons follow the name",
  byId["p-groc"].bucket.iconKey === "groceries" && byId["p-dine"].bucket.iconKey === "dining",
);

// --- Periods ---------------------------------------------------------------------------------

const d = (iso) => new Date(`${iso}T12:00:00Z`);
check(
  "before the refill day, the period is last month's",
  plan.periodOf(d("2027-06-03"), 15) === "2027-05",
);
check(
  "on the refill day, the period is this month's",
  plan.periodOf(d("2027-06-15"), 15) === "2027-06",
);
check("early January belongs to last December", plan.periodOf(d("2027-01-03"), 15) === "2026-12");
check("periods between count across a year", plan.periodsBetween("2026-11", "2027-02") === 3);

// --- First budget -----------------------------------------------------------------------------

const fresh = st.stateFromPlan(base, d("2027-03-10"));
check(
  "a first budget fills each bucket to its plan",
  bal(fresh, "p-groc") === 400 && close(bal(fresh, "b4"), 1100),
);
check(
  "its starting balances match, so the bars start full",
  fresh.startingBalances["p-groc"] === 400,
);
check("it starts with no history", fresh.transactions.length === 0 && fresh.pending.length === 0);
check("it records the period it started in", fresh.budget.lastPeriod === "2027-03");

// --- Refill ----------------------------------------------------------------------------------

const spend = (state, id, amount) => ({
  ...state,
  buckets: state.buckets.map((b) =>
    b.id === id ? { ...b, balance: Math.round((b.balance - amount) * 100) / 100 } : b,
  ),
});

{
  const same = st.applyRefill(fresh, d("2027-03-28"));
  check("no refill inside the same period", same.refills === 0 && same.state === fresh);
}

{
  let s1 = spend(fresh, "p-groc", 100); // 300 left
  s1 = spend(s1, "p-dine", 260); // -60
  const r = st.applyRefill(s1, d("2027-04-01"));
  check(
    "rollover keep: leftovers stay on top of the new month",
    bal(r.state, "p-groc") === 700,
    String(bal(r.state, "p-groc")),
  );
  check(
    "an overspend carries into the new month",
    bal(r.state, "p-dine") === 140,
    String(bal(r.state, "p-dine")),
  );
  check("Savings refills with its own amount", close(bal(r.state, "b4"), 2200));
  check(
    "Bills reset to their plan rather than piling up",
    bal(r.state, "p-bills") === 1280,
    String(bal(r.state, "p-bills")),
  );
  check("the bars restart from the refilled balance", r.state.startingBalances["p-groc"] === 700);
  check("the period moves on", r.state.budget.lastPeriod === "2027-04" && r.refills === 1);
}

{
  const sweeping = st.stateFromPlan({ ...base, rollover: "savings" }, d("2027-03-10"));
  let s2 = spend(sweeping, "p-groc", 100); // 300 left
  s2 = spend(s2, "p-dine", 260); // -60
  const r = st.applyRefill(s2, d("2027-04-02"));
  check("rollover savings: a bucket starts the month at its plan", bal(r.state, "p-groc") === 400);
  check("an overspend still carries, it is not forgiven", bal(r.state, "p-dine") === 140);
  // Leftovers swept: groceries 300, gas 150, shop 120 = 570 (bills are not swept); plus Savings' own 1100.
  check(
    "the leftovers land in Savings with its own refill",
    close(bal(r.state, "b4"), 1100 + 1100 + 570),
    String(bal(r.state, "b4")),
  );
  check("Bills are never swept into Savings", bal(r.state, "p-bills") === 1280);
  const total = (st_) => st_.buckets.reduce((t, b) => t + b.balance, 0);
  check(
    "a refill adds one month of income, less the bills already paid",
    close(total(r.state) - total(s2), s.income - 1280),
    `${total(r.state) - total(s2)} vs ${s.income - 1280}`,
  );
  {
    const overBills = spend(sweeping, "p-bills", 1330); // a bill came in $50 high
    check(
      "a Bills overspend carries",
      bal(st.applyRefill(overBills, d("2027-04-02")).state, "p-bills") === 1230,
    );
  }
}

{
  const r = st.applyRefill(fresh, d("2027-06-05"));
  check(
    "missed months are each refilled",
    r.refills === 3 && bal(r.state, "p-groc") === 1600,
    String(bal(r.state, "p-groc")),
  );
}

{
  const withOwn = {
    ...fresh,
    buckets: [
      ...fresh.buckets,
      {
        id: "mine",
        name: "Mine",
        balance: 25,
        limit: null,
        ownerType: "self",
        iconKey: "default",
        accent: "x",
        tag: "want",
      },
    ],
  };
  const r = st.applyRefill(withOwn, d("2027-04-01"));
  check("a bucket made by hand, outside the plan, is left alone", bal(r.state, "mine") === 25);
}

check(
  "a state with no budget is never refilled",
  st.applyRefill({ ...fresh, budget: undefined }, d("2028-01-01")).refills === 0,
);

// --- Editing the budget -----------------------------------------------------------------------

{
  let s3 = spend(fresh, "p-groc", 100); // 300 of 400
  s3 = {
    ...s3,
    transactions: [
      { id: "t1", amount: 30, label: "Lunch", bucketId: "p-shop", intent: "want", timestamp: 1 },
    ],
  };
  const edited = st.applyPlanEdit(s3, {
    ...base,
    lines: base.lines
      .filter((l) => l.id !== "dine" && l.id !== "shop")
      .map((l) => (l.id === "groc" ? { ...l, amount: 450 } : l))
      .concat([{ id: "pets", kind: "need", name: "Pets", amount: 60 }]),
  });
  check(
    "raising a bucket mid-month adds only the difference",
    bal(edited, "p-groc") === 350,
    String(bal(edited, "p-groc")),
  );
  check("its bar grows by the same amount", edited.startingBalances["p-groc"] === 450);
  check("a new line arrives full", bal(edited, "p-pets") === 60);
  check(
    "a dropped bucket with no history is removed",
    !edited.buckets.some((b) => b.id === "p-dine"),
  );
  check(
    "a dropped bucket with history stays",
    edited.buckets.some((b) => b.id === "p-shop"),
  );
  check("a kept-but-dropped bucket no longer refills", !("p-shop" in edited.budget.allocations));
  check("the edit keeps the current period", edited.budget.lastPeriod === "2027-03");
  check("the edit keeps the history", edited.transactions.length === 1);
}

// --- Untrusted plans and storage -------------------------------------------------------------

check("a good plan validates", plan.validatePlan(base) !== null);
check(
  "a negative amount is refused",
  plan.validatePlan({ ...base, lines: [{ id: "x", kind: "want", name: "x", amount: -5 }] }) ===
    null,
);
check(
  "an unknown kind is refused",
  plan.validatePlan({ ...base, lines: [{ id: "x", kind: "loan", name: "x", amount: 5 }] }) === null,
);
check(
  "a duplicate line id is refused",
  plan.validatePlan({ ...base, lines: [base.lines[0], base.lines[0]] }) === null,
);
check(
  "a bad frequency is refused",
  plan.validatePlan({
    ...base,
    incomes: [{ id: "a", label: "", amount: 1, frequency: "daily" }],
  }) === null,
);
check(
  "a refill day is clamped to 1 to 28",
  plan.validatePlan({ ...base, refillDay: 31 }).refillDay === 28,
);

{
  const raw = persist.serializeState(fresh);
  const back = persist.deserializeState(raw);
  check(
    "a budget survives a save and load",
    back?.budget?.lastPeriod === "2027-03" && back.budget.plan.lines.length === 7,
  );
  const broken = JSON.parse(raw);
  broken.state.budget.allocations["p-groc"] = "lots";
  check(
    "a budget that cannot be read fails the whole state",
    persist.deserializeState(JSON.stringify(broken)) === null,
  );
  const old = JSON.parse(raw);
  delete old.state.budget;
  check(
    "a state with no budget still loads",
    persist.deserializeState(JSON.stringify(old)) !== null,
  );
}

console.log(failures ? `\n${failures} budget check(s) failed.` : "\nALL PASS");
process.exitCode = failures ? 1 : 0;
