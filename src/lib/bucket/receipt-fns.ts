import { createServerFn } from "@tanstack/react-start";
import { MODELS, createTokenFactoryAdapter } from "@/engine";
import {
  UNREADABLE,
  buildReceiptMessages,
  parseReceiptReply,
  receiptLabel,
  type ParsedReceipt,
} from "@/engine/receipt";
import { getEnvVar, getSecret } from "@/lib/server-env";
import { requireSessionId } from "@/lib/server/session";
import { checkBudget, checkGlobalCeiling, recordUsage } from "@/lib/server/budget";
import { isPilot } from "@/lib/server/pilot";
import { parseReceipt as sampleReceipt } from "@/lib/receipt-ocr";

/**
 * What the browser gets back.
 *
 * `source` says where the numbers came from, so the screen never presents an invented
 * receipt as a read one: "read" is the vision model, "sample" is the demo's stand-in (only
 * ever on the public demo, never in the pilot), "unavailable" means nothing was read and the
 * form opens empty.
 */
export type ReceiptResult = {
  source: "read" | "sample" | "unavailable";
  merchant: string;
  total: number;
  date: string;
  label: string;
  itemCount: number;
  confidence: number;
};

/** A phone photo after the browser shrinks it is ~200-600 KB; this leaves room and stops abuse. */
const MAX_DATA_URL_CHARS = 2_500_000;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function validate(data: unknown): { image: string } {
  if (typeof data !== "object" || data === null) throw new Error("Invalid receipt request");
  const image = (data as Record<string, unknown>).image;
  if (typeof image !== "string" || image.length > MAX_DATA_URL_CHARS || !DATA_URL.test(image)) {
    throw new Error("The receipt must be a JPEG, PNG or WebP photo under about 2 MB");
  }
  return { image };
}

const toResult = (source: ReceiptResult["source"], r: ParsedReceipt): ReceiptResult => ({
  source,
  merchant: r.merchant,
  total: r.total,
  date: r.date,
  label: receiptLabel(r),
  itemCount: r.items.length,
  confidence: r.confidence,
});

const unavailable = (): ReceiptResult => toResult("unavailable", UNREADABLE);

/** The demo's stand-in, labelled as such. The pilot never gets one. */
async function sampleOrNothing(): Promise<ReceiptResult> {
  if (isPilot()) return unavailable();
  const s = await sampleReceipt(new File([], "sample"));
  return {
    source: "sample",
    merchant: s.merchant,
    total: s.total,
    date: s.date,
    label: s.merchant,
    itemCount: 0,
    confidence: s.confidence,
  };
}

export const readReceipt = createServerFn({ method: "POST" })
  .inputValidator(validate)
  .handler(async ({ data }): Promise<ReceiptResult> => {
    const sessionId = await requireSessionId();
    const apiKey = getSecret("NEBIUS_API_KEY");
    if (!apiKey) return sampleOrNothing();

    const allowed = await checkBudget(sessionId, "vision");
    if (!allowed.allowed) {
      console.warn(`[receipt] budget guard declined a read: ${allowed.reason}`);
      return unavailable();
    }
    const ceiling = await checkGlobalCeiling();
    if (ceiling.reached) {
      console.warn(`[receipt] global ceiling reached: ${ceiling.reason}`);
      return unavailable();
    }

    const model = getEnvVar("RECEIPT_MODEL") || MODELS.vision;
    const adapter = createTokenFactoryAdapter({ apiKey, timeoutMs: 45_000 });
    const started = Date.now();
    try {
      const reply = await adapter.complete({
        model,
        messages: buildReceiptMessages(data.image),
        maxTokens: 1500,
        temperature: 0,
      });
      const parsed = parseReceiptReply(reply.text);
      recordUsage({
        sessionId,
        telemetry: {
          tier: "vision",
          model,
          adapter: adapter.name,
          latencyMs: Date.now() - started,
          usage: reply.usage,
        },
        agreed: true,
      });
      return toResult(parsed.total > 0 || parsed.merchant ? "read" : "unavailable", parsed);
    } catch (error) {
      console.error("[receipt] read failed", error);
      return unavailable();
    }
  });
