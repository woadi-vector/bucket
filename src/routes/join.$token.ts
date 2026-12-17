import { createFileRoute } from "@tanstack/react-router";
import { isPilot, personForToken } from "@/lib/server/pilot";
import { COOKIE_NAME, MAX_AGE_SECONDS } from "@/lib/server/session";

/**
 * GET /join/<token>: an invite link for the pilot.
 *
 * Binds this browser to the invited person's session and sends them home. Opening the same link
 * on a phone and a laptop binds both, so one budget follows them. A wrong or revoked token, or
 * any visit to the public demo, simply goes home with nothing set.
 */
export const Route = createFileRoute("/join/$token")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const home = new URL("/", request.url).toString();
        const person = isPilot() ? await personForToken(params.token) : null;
        const headers = new Headers({ location: home, "cache-control": "no-store" });
        if (person) {
          const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
          headers.append(
            "set-cookie",
            `${COOKIE_NAME}=${person.sessionId}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure}`,
          );
        }
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
