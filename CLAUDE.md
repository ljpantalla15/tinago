# CLAUDE.md

Barangay Tinago Health Center Resident Profiling and Masterlist System, v2.
The full plan is in `BUILD_PLAN.md`. Work happens one task card at a time (section 14).

## How to work

- Start each session by reading the task card in `BUILD_PLAN.md` section 14.4, then the plan sections it lists, then the files under "Touches".
- Do one card per session. Do not start the next card unless asked.
- Cards marked HUMAN: stop, explain what the person needs to do, and wait.
- Write or update tests in the same card as the code.
- Run the card's Check command (section 14.3). A card is done only when the Check passes.
- When done, tick the card's checkbox in `BUILD_PLAN.md` and give a short summary of the files changed.
- Branch per card: `v2/T05-roles-api`. Do not push or merge unless asked.

## Hard rules

- Open source tools only. Ask before adding any dependency not listed in `BUILD_PLAN.md` section 3.
- Containers run on Podman (`podman compose`), not Docker.
- Never delete residents, households, or users. Set `is_active = false` with a reason.
- Every data change runs inside `withTransaction()` so audit triggers fill `created_by`, `updated_by`, and `change_log`.
- `change_log` is append-only. Never add UPDATE or DELETE paths to it.
- Real resident data lives only in production. Tests, seeds, fixtures, and screenshots use generated data. Never copy data from a production database.
- No secrets in code or commits. `.env`, `certs/`, and backup keys stay out of Git.
- Code lists, validation, age group, and masterlist rules come from `packages/shared`. Do not duplicate them in API or web.
- Printed forms must match the paper Household Profiling Form (`docs/forms/household-profiling-form-scan.jpg`). Print CSS uses `mm` and `pt` only. Page is 8.5 x 13 in landscape.
- Roles are BHW and ADMIN only.
- Production database is Neon Free (PostgreSQL). Use plain PostgreSQL features only, the `pg` driver, and transaction-local `set_config`. Schema changes go through `scripts/migrate.js`.
- Never print, log, or commit `DATABASE_URL` or any production secret.
- Production hosting is Vercel Hobby (BUILD_PLAN.md 11.11 to 11.14). The API stays stateless: no in-memory state shared between requests, no timers, no disk writes. `server.js` keeps `app.listen()` for Podman.

## Commands

```bash
# database for tests (publishes 127.0.0.1:5432). The migrate step builds the schema and loads the demo seed when BHC_ENV=test.
podman compose -f compose.yaml -f compose.test.yaml up -d db migrate

# checks
# api tests refuse any DATABASE_URL that is not on this computer. Set it to the local database if .env points elsewhere.
cd api && npm test
cd packages/shared && npm test
cd web && npm run build
cd web && npm test
cd web && npx playwright test

# full stack
podman compose --profile app up --build -d
curl -fsk https://localhost:8443/api/health
podman compose --profile app down
```

## UI rules (BUILD_PLAN.md section 5)

- Design at 360 px wide first.
- Components: shadcn/ui in `web/src/components/ui/`. Use one before writing a custom component. Add variants, do not fork per screen.
- Coded fields use `ChipGroup` (shadcn `toggle-group`) with paper-form codes, not dropdowns.
- Icons: `lucide-react` only, imported through `web/src/lib/icons.js`. One icon per meaning (BUILD_PLAN.md 5.10). Stroke 2, 20 px in content, 24 px in nav. Icons sit next to text labels.
- No emojis anywhere: UI, toasts, print, comments, docs, commits, seed data. `npm run lint:no-emoji` must pass.
- Tokens from `web/src/styles/tokens.css`. Colors: the BUILD_PLAN.md 5.2 table. Blue is primary, amber is pending, emerald is done, rose is error. Programme colors come from the Naga City logo. No new colors without updating section 5.2.
- Look: based on the Atlassian Design System values, with our own blue, logo, and font. White surfaces, 1 px borders, 8 px card and 6 px control radius, small status labels. Shadows only on board cards, the sign-in card, dialogs, and toasts. No gradients. Phones use a docked tab bar. Tablets and desktop use a left menu. Do not add Atlassian logos, fonts, or packages.
- Logo: Naga City, `web/public/naga-logo.svg` (vector, transparent background; never use a PNG with a white background). Font: Google Sans. Sentence case. Small section labels may use all caps (`label-caps`).
- Tap targets 48 px minimum. Lists, tables, menus, and standard buttons are 40 px only on computers with a mouse (`mouse:` variant). Visible focus ring. Respect reduced motion.
- Button text names the action. Toasts repeat the same verb.

## Writing style for docs and UI text

Plain words, short sentences, active voice. No em dashes.
