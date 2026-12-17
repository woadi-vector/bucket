import { getCookie, getRequestUrl, setCookie } from "@tanstack/react-start/server";
import { isPilot, personForSession } from "./pilot";

export const COOKIE_NAME = "bucket_sid";
/** The pilot invite token, kept on the devices that opened it so Settings can show the link again. */
export const INVITE_COOKIE = "bucket_invite";
export const MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Per-visitor identity, with no login.
 *
 * The app must work for a judge who opens the URL cold, so there is nothing to sign in to.
 * An opaque cookie is what separates one visitor's buckets from another's: refreshing keeps
 * your data, and a private window has no cookie, so it gets a fresh seeded app. That is
 * exactly the behaviour Phase 2's checkpoint asks for.
 *
 * The id is opaque and carries no personal data.
 */
export function getOrCreateSessionId(): string {
  const existing = getCookie(COOKIE_NAME);
  if (existing && UUID_RE.test(existing)) return existing;

  const id = crypto.randomUUID();

  // Chrome allows Secure cookies on http://localhost, but other browsers are stricter,
  // so mark it Secure only when the request actually is.
  let secure = true;
  try {
    secure = getRequestUrl().protocol === "https:";
  } catch {
    secure = false;
  }

  setCookie(COOKIE_NAME, id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
    secure,
  });

  return id;
}

/** The session id in this request's cookie, without creating one. */
export function readSessionId(): string | null {
  const existing = getCookie(COOKIE_NAME);
  return existing && UUID_RE.test(existing) ? existing : null;
}

export class InviteRequiredError extends Error {
  constructor() {
    super("This Bucket is invite only.");
  }
}

/**
 * The session to act for, in a server function that writes or spends.
 *
 * On the demo this is the same as {@link getOrCreateSessionId}. On the pilot a session is
 * never minted for a stranger: the cookie has to name someone who opened an invite, and
 * anything else is refused before it can save a budget or call a model.
 */
export async function requireSessionId(): Promise<string> {
  if (!isPilot()) return getOrCreateSessionId();
  const person = await personForSession(readSessionId());
  if (!person) throw new InviteRequiredError();
  return person.sessionId;
}
