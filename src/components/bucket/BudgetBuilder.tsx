import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, resolveBucketIcon } from "@/lib/bucket-store";
import {
  FREQUENCY_LABEL,
  SUGGESTIONS,
  planToBuckets,
  summarize,
  type BudgetLine,
  type BudgetPlan,
  type Income,
  type LineKind,
  type PayFrequency,
} from "@/lib/budget-plan";
import { saveBudgetPlan } from "@/lib/bucket/home-fns";
import type { BucketState } from "@/lib/bucket/reducer";

/**
 * The budget builder: the person describes their month, and Bucket makes the envelopes.
 *
 * It asks in the order people already think about money: what comes in, what leaves on its
 * own, what has to be bought, what is a choice, what gets kept. A running line at the bottom
 * shows what is left to assign after every change, because that number is the whole exercise:
 * every dollar gets a job before the month starts. Nothing here judges the choices. It shows
 * the split and lets the person decide.
 */

const newId = () => crypto.randomUUID().slice(0, 8);

const STEPS = ["Income", "Bills", "Needs", "Wants", "Savings", "Review"] as const;
type Step = (typeof STEPS)[number];

const STEP_COPY: Record<Step, { title: string; body: string }> = {
  Income: {
    title: "What comes in?",
    body: "Take-home pay, after taxes. Add each paycheck the way it arrives and Bucket works out the month.",
  },
  Bills: {
    title: "What leaves on its own?",
    body: "Fixed bills: the same amount every month. They share one Bills bucket that resets each month on its own, so there's no need to log the rent. Log a bill only when it comes in higher than planned.",
  },
  Needs: {
    title: "What has to be bought?",
    body: "Spending that changes month to month but has to happen. Each one becomes a need bucket.",
  },
  Wants: {
    title: "What's a choice?",
    body: "The fun money, and the spending you'd like to keep an eye on. Each one becomes a want bucket, and those are the ones Bucket asks you to pause on.",
  },
  Savings: {
    title: "What do you keep?",
    body: "Money set aside on purpose. Anything left unassigned at the end also goes to Savings, so no dollar is without a place.",
  },
  Review: {
    title: "Your buckets",
    body: "This is what Bucket will make. You can change the budget any time from the home screen.",
  },
};

const KIND_COLOR: Record<LineKind, string> = {
  bill: "oklch(0.62 0.06 240)",
  need: "var(--need)",
  want: "var(--want)",
  savings: "oklch(0.6 0.08 195)",
};

const emptyPlan = (): BudgetPlan => ({
  incomes: [{ id: newId(), label: "Paycheck", amount: 0, frequency: "biweekly" }],
  lines: [{ id: newId(), kind: "savings", name: "Savings", amount: 0 }],
  refillDay: 1,
  rollover: "keep",
});

const toAmount = (raw: string) => {
  const n = parseFloat(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};

export function BudgetBuilder({
  name,
  initialPlan,
  onSaved,
  onCancel,
}: {
  name: string;
  initialPlan?: BudgetPlan;
  onSaved: (state: BucketState) => void;
  onCancel?: () => void;
}) {
  const [plan, setPlan] = useState<BudgetPlan>(() => initialPlan ?? emptyPlan());
  const [stepIndex, setStepIndex] = useState(initialPlan ? STEPS.length - 1 : 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = STEPS[stepIndex];
  const summary = useMemo(() => summarize(plan), [plan]);
  const firstName = name.split(" ")[0];

  const setIncome = (id: string, patch: Partial<Income>) =>
    setPlan((p) => ({
      ...p,
      incomes: p.incomes.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    }));
  const setLine = (id: string, patch: Partial<BudgetLine>) =>
    setPlan((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const addLine = (kind: LineKind, lineName = "") =>
    setPlan((p) => ({
      ...p,
      lines: [...p.lines, { id: newId(), kind, name: lineName, amount: 0 }],
    }));
  const removeLine = (id: string) =>
    setPlan((p) => ({ ...p, lines: p.lines.filter((l) => l.id !== id) }));

  const canContinue =
    step === "Income" ? summary.income > 0 : step === "Review" ? summary.left >= 0 : true;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // Unnamed lines are dropped, and so are bills, needs and wants left at $0: a bucket that
      // starts empty by accident reads like a mistake on the first day.
      const cleaned: BudgetPlan = {
        ...plan,
        incomes: plan.incomes.filter((i) => i.amount > 0),
        lines: plan.lines
          .map((l) => ({ ...l, name: l.name.trim() }))
          .filter((l) => l.kind === "savings" || (l.name && l.amount > 0)),
      };
      const state = await saveBudgetPlan({ data: cleaned });
      onSaved(state);
    } catch (e) {
      console.error("[budget] save failed", e);
      setError("That didn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-xl px-5 pb-48 pt-10">
        <header className="flex items-center justify-between">
          <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {initialPlan ? "Edit your budget" : `Welcome, ${firstName}`}
          </div>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel} className="h-8 rounded-lg">
              Cancel
            </Button>
          )}
        </header>

        <ol className="mt-3 flex gap-1.5" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1">
              <button
                type="button"
                onClick={() => (i <= stepIndex || initialPlan ? setStepIndex(i) : undefined)}
                className="flex h-6 w-full items-center"
                aria-label={s}
                aria-current={i === stepIndex ? "step" : undefined}
              >
                <span
                  className={
                    "h-1.5 w-full rounded-full transition-colors " +
                    (i <= stepIndex ? "bg-primary" : "bg-secondary")
                  }
                />
              </button>
            </li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          <motion.section
            key={step}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.18 }}
            className="mt-8"
          >
            <h1 className="text-3xl font-semibold tracking-tight">{STEP_COPY[step].title}</h1>
            <p className="mt-2 text-base leading-relaxed text-muted-foreground">
              {STEP_COPY[step].body}
            </p>

            <div className="mt-6">
              {step === "Income" && (
                <div className="space-y-3">
                  {plan.incomes.map((i) => (
                    <div key={i.id} className="rounded-2xl border border-border bg-card p-4">
                      <div className="flex gap-2">
                        <Input
                          value={i.label}
                          onChange={(e) => setIncome(i.id, { label: e.target.value })}
                          placeholder="Paycheck"
                          aria-label="Income name"
                          className="h-11 rounded-xl"
                        />
                        {plan.incomes.length > 1 && (
                          <RemoveBtn
                            onClick={() =>
                              setPlan((p) => ({
                                ...p,
                                incomes: p.incomes.filter((x) => x.id !== i.id),
                              }))
                            }
                          />
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <MoneyInput
                          value={i.amount}
                          onChange={(n) => setIncome(i.id, { amount: n })}
                          label="Amount per paycheck"
                        />
                        <select
                          value={i.frequency}
                          onChange={(e) =>
                            setIncome(i.id, { frequency: e.target.value as PayFrequency })
                          }
                          className="h-11 rounded-xl border border-input bg-background px-3 text-sm"
                          aria-label="How often"
                        >
                          {(Object.keys(FREQUENCY_LABEL) as PayFrequency[]).map((f) => (
                            <option key={f} value={f}>
                              {FREQUENCY_LABEL[f]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    className="h-11 w-full rounded-xl"
                    onClick={() =>
                      setPlan((p) => ({
                        ...p,
                        incomes: [
                          ...p.incomes,
                          { id: newId(), label: "", amount: 0, frequency: "monthly" },
                        ],
                      }))
                    }
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    Add another income
                  </Button>
                  <p className="pt-1 text-sm">
                    That's about{" "}
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(summary.income)}
                    </span>{" "}
                    a month.
                  </p>
                </div>
              )}

              {step === "Bills" && (
                <LineEditor
                  kind="bill"
                  plan={plan}
                  setLine={setLine}
                  addLine={addLine}
                  removeLine={removeLine}
                />
              )}
              {step === "Needs" && (
                <LineEditor
                  kind="need"
                  plan={plan}
                  setLine={setLine}
                  addLine={addLine}
                  removeLine={removeLine}
                />
              )}
              {step === "Wants" && (
                <LineEditor
                  kind="want"
                  plan={plan}
                  setLine={setLine}
                  addLine={addLine}
                  removeLine={removeLine}
                />
              )}

              {step === "Savings" && (
                <div className="space-y-3">
                  <LineEditor
                    kind="savings"
                    plan={plan}
                    setLine={setLine}
                    addLine={addLine}
                    removeLine={removeLine}
                  />
                  {summary.left > 0 && (
                    <Button
                      variant="outline"
                      className="h-11 w-full rounded-xl"
                      onClick={() => {
                        const target = plan.lines.find((l) => l.kind === "savings");
                        if (target)
                          setLine(target.id, {
                            amount: Math.round((target.amount + summary.left) * 100) / 100,
                          });
                        else addLine("savings", "Savings");
                      }}
                    >
                      Put the {formatCurrency(summary.left)} left into Savings
                    </Button>
                  )}
                </div>
              )}

              {step === "Review" && <Review plan={plan} setPlan={setPlan} />}
            </div>
          </motion.section>
        </AnimatePresence>
      </div>

      {/* The running total. It sits under every step because it is the point of every step. */}
      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background/95 backdrop-blur">
        <div className="mx-auto max-w-xl px-5 py-4">
          <SplitBar summary={summary} />
          <div className="mt-2 flex items-baseline justify-between text-sm">
            <span className="text-muted-foreground">
              {formatCurrency(summary.assigned)} of {formatCurrency(summary.income)} assigned
            </span>
            <span
              className={
                "font-semibold tabular-nums " +
                (summary.left < 0 ? "text-destructive" : "text-foreground")
              }
            >
              {summary.left < 0
                ? `${formatCurrency(-summary.left)} over`
                : `${formatCurrency(summary.left)} left`}
            </span>
          </div>
          {step === "Review" && summary.left < 0 && (
            <p className="mt-1 text-xs text-destructive">
              The plan spends more than comes in each month. Trim a line or add income to continue.
            </p>
          )}
          {step === "Income" && summary.income <= 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              Enter a paycheck amount to continue.
            </p>
          )}
          {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
          <div className="mt-3 flex gap-2">
            {stepIndex > 0 && (
              <Button
                variant="outline"
                className="h-12 rounded-xl px-4"
                onClick={() => setStepIndex((i) => i - 1)}
                disabled={saving}
                aria-label="Back"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            {step !== "Review" ? (
              <Button
                className="h-12 flex-1 rounded-xl text-base"
                disabled={!canContinue}
                onClick={() => setStepIndex((i) => i + 1)}
              >
                Next: {STEPS[stepIndex + 1]}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            ) : (
              <Button
                className="h-12 flex-1 rounded-xl text-base"
                disabled={!canContinue || saving}
                onClick={save}
              >
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {initialPlan ? "Save my budget" : "Make my buckets"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LineEditor({
  kind,
  plan,
  setLine,
  addLine,
  removeLine,
}: {
  kind: LineKind;
  plan: BudgetPlan;
  setLine: (id: string, patch: Partial<BudgetLine>) => void;
  addLine: (kind: LineKind, name?: string) => void;
  removeLine: (id: string) => void;
}) {
  const lines = plan.lines.filter((l) => l.kind === kind);
  const taken = new Set(lines.map((l) => l.name.trim().toLowerCase()));
  const suggestions = kind === "savings" ? ["Emergency fund", "Big purchase"] : SUGGESTIONS[kind];
  const open = suggestions.filter((s) => !taken.has(s.toLowerCase()));

  return (
    <div className="space-y-3">
      {open.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {open.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addLine(kind, s)}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-card px-3 text-sm transition-colors hover:bg-secondary"
            >
              <Plus className="h-3.5 w-3.5" />
              {s}
            </button>
          ))}
        </div>
      )}
      <AnimatePresence initial={false}>
        {lines.map((l) => (
          <motion.div
            key={l.id}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="flex gap-2"
          >
            <Input
              value={l.name}
              onChange={(e) => setLine(l.id, { name: e.target.value })}
              placeholder="Name"
              aria-label="Name"
              className="h-11 flex-1 rounded-xl"
            />
            <div className="w-28 shrink-0 sm:w-36">
              <MoneyInput
                value={l.amount}
                onChange={(n) => setLine(l.id, { amount: n })}
                label="Monthly amount"
              />
            </div>
            <RemoveBtn onClick={() => removeLine(l.id)} />
          </motion.div>
        ))}
      </AnimatePresence>
      <Button variant="ghost" className="h-10 rounded-xl px-3" onClick={() => addLine(kind)}>
        <Plus className="mr-1.5 h-4 w-4" />
        Add your own
      </Button>
      {lines.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {lines.length} {lines.length === 1 ? "line" : "lines"},{" "}
          <span className="font-medium text-foreground tabular-nums">
            {formatCurrency(lines.reduce((s, l) => s + l.amount, 0))}
          </span>{" "}
          a month
        </p>
      )}
    </div>
  );
}

function Review({
  plan,
  setPlan,
}: {
  plan: BudgetPlan;
  setPlan: (fn: (p: BudgetPlan) => BudgetPlan) => void;
}) {
  const planned = planToBuckets({
    ...plan,
    lines: plan.lines.filter((l) => l.kind === "savings" || (l.name.trim() && l.amount > 0)),
  });
  const left = summarize(plan).left;
  return (
    <div className="space-y-5">
      {left > 0 && (
        <p className="rounded-xl bg-accent/40 px-3 py-2 text-sm">
          Savings includes the {formatCurrency(left)} you didn't assign, so every dollar has a
          place.
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {planned.map(({ bucket, monthly }) => {
          const Icon = resolveBucketIcon(bucket.iconKey);
          const generic = bucket.id === "b5";
          return (
            <li
              key={bucket.id}
              className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3"
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: bucket.accent }}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{bucket.name}</div>
                <div className="text-xs text-muted-foreground">
                  {generic
                    ? "Starts empty, for anything that fits nowhere"
                    : bucket.tag === "want"
                      ? "Want"
                      : "Need"}
                </div>
              </div>
              <div className="text-sm font-semibold tabular-nums">{formatCurrency(monthly)}</div>
            </li>
          );
        })}
      </ul>

      <div className="rounded-2xl border border-border bg-card p-4 space-y-4">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            <span className="font-medium">Refill day</span>
            <span className="block text-xs text-muted-foreground">
              Your buckets fill back up on this day each month.
            </span>
          </span>
          <select
            value={plan.refillDay}
            onChange={(e) => setPlan((p) => ({ ...p, refillDay: Number(e.target.value) }))}
            className="h-10 rounded-xl border border-input bg-background px-3 text-sm"
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {ordinal(d)}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="text-sm">
          <legend className="font-medium">Money left in a bucket at the end of the month</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(
              [
                ["keep", "Stays in its bucket", "Next month starts with a little extra."],
                [
                  "savings",
                  "Goes to Savings",
                  "Every bucket starts fresh; you see what you didn't spend.",
                ],
              ] as const
            ).map(([value, title, hint]) => (
              <label
                key={value}
                className={
                  "cursor-pointer rounded-xl border p-3 transition-colors " +
                  (plan.rollover === value ? "border-primary bg-accent/40" : "border-border")
                }
              >
                <input
                  type="radio"
                  name="rollover"
                  className="sr-only"
                  checked={plan.rollover === value}
                  onChange={() => setPlan((p) => ({ ...p, rollover: value }))}
                />
                <span className="font-medium">{title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            A bucket that goes over always carries it: next month starts that much lower.
          </p>
        </fieldset>
      </div>
    </div>
  );
}

function SplitBar({ summary }: { summary: ReturnType<typeof summarize> }) {
  const base = Math.max(summary.income, summary.assigned, 1);
  const parts: [LineKind, number][] = [
    ["bill", summary.bills],
    ["need", summary.needs],
    ["want", summary.wants],
    ["savings", summary.savings],
  ];
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
        {parts.map(([k, v]) =>
          v > 0 ? (
            <div key={k} style={{ width: `${(v / base) * 100}%`, background: KIND_COLOR[k] }} />
          ) : null,
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
        {parts.map(([k, v]) => (
          <span key={k} className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: KIND_COLOR[k] }} />
            {k === "bill"
              ? "Bills"
              : k === "need"
                ? "Needs"
                : k === "want"
                  ? "Wants"
                  : "Savings"}{" "}
            <span className="tabular-nums">
              {summary.income > 0
                ? `${Math.round((v / summary.income) * 100)}%`
                : formatCurrency(v)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function MoneyInput({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const [draft, setDraft] = useState(value ? String(value) : "");
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
        $
      </span>
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        value={draft}
        placeholder="0"
        aria-label={label}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(toAmount(e.target.value));
        }}
        className="h-11 rounded-xl pl-7 tabular-nums"
      />
    </div>
  );
}

function RemoveBtn({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onClick}
      className="h-11 w-11 shrink-0 rounded-xl"
      aria-label="Remove"
    >
      <X className="h-4 w-4" />
    </Button>
  );
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
