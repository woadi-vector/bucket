# The pilot

A private Bucket for a few invited people, running their real budgets. It is the same code as the
public demo, deployed as its own Worker (`bucket-pilot`) on its own database (`bucket-pilot-db`)
with `PILOT_MODE` set to `1`. The demo (`bucket`) and the PayPal entry (`bucket-paypal`) are never
touched by it.

## What is different in pilot mode

- **Invite only.** A visitor without an invite sees a short "invite only" page and nothing is
  created for them. Server functions that save or call a model refuse a session that is not on
  the invite list.
- **The budget builder first.** An invited person starts with no seeded history. They describe
  their month (income by paycheck, bills, everyday needs, wants, savings) and Bucket makes the
  buckets: one need bucket for all the bills, one bucket per need and per want, Savings with
  everything unassigned, and Everything Else at $0.
- **Monthly refill.** On the refill day each bucket fills back to its plan. Leftovers either stay
  or go to Savings (the person's choice). Bills reset to their plan, since nobody logs the rent.
  An overspend always carries into the next month.
- **No PayPal, no agent shop, no demo player.** Purchases are logged the way the person already
  pays; Bucket does the sorting, the pushback and the pause.

The rules for the money are in `src/lib/budget-plan.ts` and `src/lib/budget-state.ts`, and
`npm run check:budget` pins each one with a fixed date.

## Setting it up (once)

The database already exists (`bucket-pilot-db`, id in `wrangler.pilot.jsonc`).

```bash
npx wrangler d1 migrations apply bucket-pilot-db --remote --config wrangler.pilot.jsonc
npm run deploy:pilot
npx wrangler secret put NEBIUS_API_KEY --name bucket-pilot
```

Always deploy the pilot with `npm run deploy:pilot`. A plain `wrangler deploy` uses the demo's
config and would put this build on the demo's Worker.

## Inviting someone

```bash
npm run pilot:invite -- "Missy"
```

It prints their link. They open it on each device they use (phone, laptop) and the same budget
follows them. Anyone holding the link can open that budget, so send it only to them. To remove
someone, delete their row from `pilot_people`.

## On their phones

- Bucket installs to the home screen (Share, then Add to Home Screen). On an iPhone the home screen app keeps its own sign-in, apart from Safari, so the first time it opens it shows the invite screen: paste the link there and it signs in.
- Settings shows the person's own link with a Copy button, for opening the same budget on another device. Only a device that opened the link can show it; the database still holds only the token's hash.
