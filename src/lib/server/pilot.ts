import { getDb, getEnvVar } from "@/lib/server-env";

/**
 * The pilot: real budgets for a few invited people, on their own Worker.
 *
 * Off unless the Worker sets PILOT_MODE to "1". The public demo never reads anything here, so
 * nothing about it changes.
 */
export function isPilot(): boolean {
  return getEnvVar("PILOT_MODE") === "1";
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type PilotPerson = { sessionId: string; name: string };

/** The person an invite token belongs to, or null. Only the token's hash is looked up. */
export async function personForToken(token: string): Promise<PilotPerson | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const db = getDb();
  if (!db) return null;
  const row = await db
    .prepare("SELECT session_id, name FROM pilot_people WHERE token_hash = ?")
    .bind(await sha256Hex(token))
    .first<{ session_id: string; name: string }>();
  return row ? { sessionId: row.session_id, name: row.name } : null;
}

/**
 * The invited person behind a session id, or null.
 *
 * Without a database (plain `npm run dev`) every session counts as invited, so the pilot can be
 * tried locally; a deployed Worker always has its database, so this never opens the door there.
 */
export async function personForSession(sessionId: string | null): Promise<PilotPerson | null> {
  if (!sessionId) return null;
  const db = getDb();
  if (!db) return { sessionId, name: "Local test" };
  const row = await db
    .prepare("SELECT session_id, name FROM pilot_people WHERE session_id = ?")
    .bind(sessionId)
    .first<{ session_id: string; name: string }>();
  return row ? { sessionId: row.session_id, name: row.name } : null;
}
