import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bot,
  Check,
  Loader2,
  Lock,
  MessageCircleWarning,
  Search,
  ShieldQuestion,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/bucket-store";
import {
  confirmAgentShop,
  proposeAgentShop,
  type ProposalResult,
  type ShopResult,
} from "@/lib/bucket/shop-fns";

type Proposal = Extract<ProposalResult, { ok: true }>;

type Props = {
  /** A purchase PayPal captured straight away (a need, or a small want). */
  onCaptured: (result: Extract<ShopResult, { ok: true }>) => void;
  /** A purchase now waiting as a PayPal hold. */
  onHeld: (result: Extract<ShopResult, { ok: true }>) => void;
};

/**
 * Sends the shopping agent out. The agent's pick comes back for review first, with the other
 * listings from the same search beside it, and nothing reaches PayPal until the person buys
 * one. The card then shows each step the purchase passed through, in order, so the person sees
 * why it was held or why it went through: what the agent picked and where it filed it, what the
 * screen thought, what the rule decided, and the PayPal record.
 */
export function AgentShop({ onCaptured, onHeld }: Props) {
  const [request, setRequest] = useState("");
  const [max, setMax] = useState("90");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ShopResult | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [passed, setPassed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const text = request.trim();
    const dollars = Number(max);
    if (text.length < 2 || !Number.isFinite(dollars) || dollars <= 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setProposal(null);
    setPassed(false);
    try {
      const r = await proposeAgentShop({
        data: { request: text, maxPriceCents: Math.round(dollars * 100) },
      });
      if (r.ok) setProposal(r);
      else setResult(r);
    } catch (e) {
      console.error("[shop] request failed", e);
      setError("The agent could not finish that request.");
    } finally {
      setBusy(false);
    }
  };

  const buy = async (productId: string) => {
    if (!proposal || buying) return;
    setBuying(productId);
    setError(null);
    try {
      const r = await confirmAgentShop({ data: { token: proposal.token, productId } });
      if (!r.ok && (r.reason === "expired" || r.reason === "invalid")) {
        setError(r.message);
        return;
      }
      const done = r as ShopResult;
      setProposal(null);
      setResult(done);
      if (done.ok && done.hold.state === "captured") onCaptured(done);
      else if (done.ok) onHeld(done);
    } catch (e) {
      console.error("[shop] purchase failed", e);
      setError("That purchase did not go through. Nothing was charged.");
    } finally {
      setBuying(null);
    }
  };

  const pass = () => {
    setProposal(null);
    setPassed(true);
  };

  return (
    <section className="mt-8 rounded-2xl border border-border bg-card p-5" data-demo="agent">
      <div className="flex items-center gap-2">
        <div className="h-8 w-8 rounded-xl bg-accent flex items-center justify-center">
          <Bot className="h-4 w-4 text-accent-foreground" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">Send your agent shopping</h2>
          <p className="text-xs text-muted-foreground">
            It buys with your PayPal. Bucket decides whether the money actually moves.
          </p>
        </div>
      </div>

      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          aria-label="What to buy"
          placeholder="e.g. running shoes"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          className="h-11 rounded-xl sm:flex-1"
          maxLength={200}
        />
        <div className="flex gap-2">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              under $
            </span>
            <Input
              aria-label="Price ceiling in dollars"
              type="number"
              inputMode="decimal"
              value={max}
              onChange={(e) => setMax(e.target.value)}
              className="h-11 w-36 rounded-xl pl-[4.25rem]"
              min={1}
              max={500}
            />
          </div>
          <Button
            type="submit"
            disabled={busy || !!buying || request.trim().length < 2}
            className="h-11 rounded-xl px-5"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span className="ml-1.5">{busy ? "Shopping…" : "Shop"}</span>
          </Button>
        </div>
      </form>

      <AnimatePresence mode="wait">
        {error && (
          <motion.p
            key="error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mt-4 text-sm text-destructive"
          >
            {error}
          </motion.p>
        )}
        {proposal && (
          <motion.div
            key="proposal"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-4"
          >
            <Review proposal={proposal} buying={buying} onBuy={buy} onPass={pass} />
          </motion.div>
        )}
        {passed && (
          <motion.p
            key="passed"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mt-4 rounded-xl bg-secondary/60 px-4 py-3 text-sm"
          >
            Nothing bought. Nothing reached PayPal.
          </motion.p>
        )}
        {result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-4"
          >
            {result.ok ? <Steps result={result} /> : <NotBought result={result} />}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** Catalog prices keep their cents: "$34.95", not the app's rounded "$35". */
const cents = (c: number) => `$${(c / 100).toFixed(2)}`;

function NotBought({ result }: { result: Extract<ShopResult, { ok: false }> }) {
  const declined = result.reason === "declined";
  return (
    <div className="rounded-xl bg-secondary/60 px-4 py-3">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
        <X className="h-3 w-3" />
        {result.overruled
          ? "Second check overruled the agent"
          : declined
            ? "The agent bought nothing"
            : "Not bought"}
      </div>
      <p className="mt-1.5 text-sm leading-relaxed">{result.message}</p>
      {declined && result.considered !== undefined && (
        <p className="mt-1 text-xs text-muted-foreground">
          It looked at {result.considered} listings. Nothing reached PayPal.
        </p>
      )}
      {declined && result.options && result.options.length > 0 && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            See what it looked at
          </summary>
          <ul className="mt-2 space-y-1.5">
            {result.options.map((o, i) => (
              <li key={i} className="leading-snug">
                <span className="font-medium">{o.title}</span>{" "}
                <span className="text-muted-foreground">
                  {cents(o.priceCents)} · {o.merchant}
                  {o.category ? ` · ${o.category}` : " · no category"}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * The agent's pick, before any money moves. The person sees what it found, where it would be
 * filed, any pushback, and what the rule will do if they buy it, with every other listing from
 * the same search beside it. Buying another listing still goes through the rule.
 */
function Review({
  proposal,
  buying,
  onBuy,
  onPass,
}: {
  proposal: Proposal;
  buying: string | null;
  onBuy: (productId: string) => void;
  onPass: () => void;
}) {
  const { product, bucket, policy } = proposal;
  const holds = policy.decision === "hold";
  return (
    <div className="space-y-2.5">
      <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
        <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          The agent's pick{proposal.models.agent ? ` · ${proposal.models.agent}` : ""} · nothing
          bought yet
        </div>
        <div className="mt-2 flex gap-3">
          {product.imageUrl && (
            <img
              src={product.imageUrl}
              alt=""
              className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain"
              loading="lazy"
            />
          )}
          <div className="min-w-0 text-sm leading-relaxed">
            <div className="font-medium">{product.title}</div>
            <div className="text-muted-foreground">
              {cents(product.priceCents)} · {product.merchant}
            </div>
            <div className="mt-1 text-xs">
              Filed under{" "}
              <span className="inline-flex items-center gap-1 font-medium">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: `var(--${bucket.tag})` }}
                />
                {bucket.name}
              </span>{" "}
              <span className="text-muted-foreground">({bucket.tag})</span>
              {proposal.check.ran && (
                <span className="text-muted-foreground">
                  {" "}
                  · {proposal.models.check ?? "Second check"} confirmed it is what you asked for
                </span>
              )}
            </div>
          </div>
        </div>
        {proposal.pushback.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm">
            {proposal.pushback.map((reason, i) => (
              <li key={i} className="flex gap-1.5 font-medium">
                <MessageCircleWarning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {reason}
              </li>
            ))}
          </ul>
        )}
        {proposal.screen.ran && !proposal.screen.agrees && (
          <p className="mt-2 text-sm font-medium">
            Bucket reads this as a want. {proposal.screen.reasoning}
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          If you buy it:{" "}
          <span className="font-medium text-foreground">
            {holds ? "held at PayPal, reserved but not taken." : "paid with PayPal straight away."}
          </span>{" "}
          {policy.reason}
        </p>
        <div className="mt-3 flex gap-2">
          <Button
            className="h-10 rounded-xl px-5"
            disabled={!!buying}
            onClick={() => onBuy(product.id)}
          >
            {buying === product.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span className={buying === product.id ? "ml-1.5" : ""}>Buy it</span>
          </Button>
          <Button
            variant="ghost"
            className="h-10 rounded-xl px-4"
            disabled={!!buying}
            onClick={onPass}
          >
            Not this
          </Button>
        </div>
      </div>

      {proposal.alternatives.length > 0 && (
        <div className="rounded-xl bg-secondary/40 px-4 py-3">
          <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Other options from the same search · {proposal.alternatives.length}
          </div>
          <ul className="mt-2 divide-y divide-border">
            {proposal.alternatives.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm leading-snug">
                  <div className="truncate font-medium">{o.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {cents(o.priceCents)} · {o.merchant}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 rounded-lg"
                  disabled={!!buying}
                  onClick={() => onBuy(o.id)}
                >
                  {buying === o.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    "Buy this instead"
                  )}
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Another listing stays in {bucket.name}, and Bucket's rule still decides whether it is
            paid or held.
          </p>
        </div>
      )}
    </div>
  );
}

function Steps({ result }: { result: Extract<ShopResult, { ok: true }> }) {
  const { product, bucket, agent, screen, policy, hold } = result;
  const held = hold.state === "held";
  return (
    <ol className="space-y-2.5">
      <Step label={`Found · ${result.considered} listings`}>
        <span className="font-medium">{product.title}</span>{" "}
        <span className="text-muted-foreground">
          {cents(product.priceCents)} · {product.merchant}
        </span>
        {product.category && (
          <div className="text-xs text-muted-foreground">{product.category}</div>
        )}
      </Step>
      <Step label={`Agent filed it under${result.models.agent ? ` · ${result.models.agent}` : ""}`}>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: `var(--${bucket.tag})` }}
          />
          {bucket.name}
        </span>{" "}
        <span className="text-muted-foreground">({bucket.tag})</span>
        {agent.reason && <div className="text-xs text-muted-foreground">{agent.reason}</div>}
      </Step>
      <Step label={`Second check${result.models.check ? ` · ${result.models.check}` : ""}`}>
        {result.check.ran ? (
          <>
            <span className="font-medium">Confirmed it is what you asked for.</span>
            {result.check.reason && (
              <div className="text-xs text-muted-foreground">{result.check.reason}</div>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">Not run. {result.check.why}</span>
        )}
      </Step>
      <Step
        label={`Screen${screen.ran && screen.model ? ` · ${screen.model}` : ""}`}
        icon={<ShieldQuestion className="h-3 w-3" />}
      >
        {screen.ran ? (
          <>
            <span className="font-medium">
              {screen.withheld
                ? "No doubt strong enough to raise."
                : screen.agrees
                  ? "Reads like a need."
                  : "Reads like a want."}
            </span>
            {screen.reasoning && (
              <div className="text-xs text-muted-foreground">{screen.reasoning}</div>
            )}
            {!screen.agrees && screen.question && (
              <div className="mt-1 text-xs italic">“{screen.question}”</div>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">
            Skipped. A want bucket is decided by its own threshold (
            {formatCurrency(bucket.holdThresholdCents / 100)}).
          </span>
        )}
      </Step>
      {bucket.tag === "want" && (
        <Step label="Pushback" icon={<MessageCircleWarning className="h-3 w-3" />}>
          {result.pushback.length > 0 ? (
            <ul className="space-y-1">
              {result.pushback.map((reason, i) => (
                <li key={i} className="font-medium">
                  {reason}
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">
              Checked your balance and recent purchases. Nothing to push back on.
            </span>
          )}
        </Step>
      )}
      <Step label="Rule · code, no model">
        <span className="font-medium">{policy.reason}</span>
      </Step>
      <li
        className={
          "rounded-xl px-4 py-3 " +
          (held ? "bg-primary/10 border border-primary/30" : "bg-accent/50")
        }
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
            {held ? <Lock className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {held ? "Held at PayPal" : "Paid with PayPal"}
          </span>
          <code className="text-xs font-mono">{hold.authorizationId}</code>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {held
            ? "The money is reserved, not taken. Keep it or let it go from the PayPal tab before the clock runs out."
            : "Captured straight away."}
        </p>
      </li>
      {result.models.provider && (
        <li className="px-1 text-[11px] text-muted-foreground">
          Models served by {result.models.provider}. The rule and the PayPal calls are code.
        </li>
      )}
    </ol>
  );
}

function Step({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="rounded-xl bg-secondary/40 px-4 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-sm leading-relaxed">{children}</div>
    </li>
  );
}
