# Build Plan: BHC System v2 (Offline-First PWA)

Barangay Tinago Health Center Resident Profiling and Masterlist System

Base: `ljpantalla15/bhc-system` (React 18 + Vite, Express, PostgreSQL 16)
Rules: open source tools only. The system holds real resident data (section 13).

---

## 1. Goals

1. Turn the web app into an installable PWA.
2. Design for phones first. A BHW encodes households on a phone during house visits.
3. Keep two roles only: BHW and Admin.
4. Support quarterly and annual house-to-house visit rounds to collect and update data.
5. Let BHWs encode with no signal. Save to the phone. Sync to the server once a connection returns.
6. Replace Docker with Podman.
7. Print the Household Profiling Form in the same layout, columns, and legends as the paper form.
8. Keep every code list and categorization from the current schema.
9. Redesign the UI/UX for outdoor, one-handed field work.
10. Split the build into task cards Claude Code finishes one session at a time.

## 2. What stays, what changes

| Area | v1 (current) | v2 (target) |
| --- | --- | --- |
| Frontend | React SPA, desktop-leaning | React PWA, mobile first, installable |
| UI/UX | Navy folder tabs, dropdowns, hand-made components | Outdoor high-contrast, paper-code chips, shadcn/ui, one lucide icon per meaning, no emojis (section 5) |
| Roles | BHW, Midwife, Admin | BHW, Admin |
| Connectivity | Online only | Offline encoding, background sync |
| Local storage | None | IndexedDB (encrypted) |
| Containers | Docker Compose | Podman (rootless) with `podman compose` or Quadlet |
| Printing | Masterlist print view | Masterlist print + Household Profiling Form print |
| Database | PostgreSQL 16 in Docker | PostgreSQL 16: Podman locally, Neon Free in production |
| Audit, no-delete rule, triggers | Yes | Yes, unchanged |

## 3. Tool list (all open source)

| Purpose | Tool | License |
| --- | --- | --- |
| Containers | Podman, podman-compose, Podman Desktop (Windows/macOS) | Apache 2.0 |
| Production database | Neon (PostgreSQL 16), Free plan | Apache 2.0 (Neon), PostgreSQL License |
| Production hosting | Vercel Hobby (service, not a code dependency) | n/a |
| Vercel pool helper | @vercel/functions | Apache 2.0 |
| PWA build | vite-plugin-pwa (Workbox inside) | MIT |
| Local database | Dexie.js over IndexedDB | Apache 2.0 |
| Local encryption | Web Crypto API (built into browsers) | n/a |
| UUIDs | `crypto.randomUUID()` (built in) | n/a |
| End-to-end tests and print PDFs | Playwright | Apache 2.0 |
| API tests | node:test + supertest (existing) | MIT |
| UI components | shadcn/ui on Radix UI primitives | MIT |
| Forms | react-hook-form, @hookform/resolvers | MIT |
| Toasts | sonner | MIT |
| Command menu, search | cmdk (inside shadcn `command`) | MIT |
| Icons | lucide-react (existing), only icon set | ISC |
| Font | Google Sans via @fontsource | SIL OFL |
| Web unit tests | Vitest, fake-indexeddb | MIT, Apache 2.0 |
| PWA icon generation | sharp | Apache 2.0 |
| Build agent | Claude Code, task cards in section 14 | n/a |
| Backup encryption | age | BSD 3-Clause |
| HTTPS certificates | certbot (Let's Encrypt) | Apache 2.0 |

No new paid service. No closed source dependency.

---

## 4. Roles

### 4.1 BHW

- Creates, edits, deactivates, and restores households and residents in assigned puroks only.
- Works offline. Holds a local copy of the assigned puroks.
- Views masterlists for assigned puroks.
- Prints the Household Profiling Form and masterlists.
- Changes own password.

### 4.2 Admin

- Manages user accounts (BHW and Admin), purok assignments, and account status.
- Views all residents, households, masterlists, archive, and change history across every purok (read-only). This absorbs the old Midwife view.
- Prints any household form or masterlist.
- Revokes a lost or stolen device (forces a wipe on next contact).
- Online only. No offline copy on Admin devices.

Decision to confirm: v1 blocked Admin from resident health data. With the Midwife role gone, someone needs a cross-purok view. This plan gives it to Admin as read-only. Record this change in `docs/PRIVACY.md`.

### 4.3 Migration tasks

1. `ALTER TYPE user_role` cannot drop a value. Create `user_role_v2 AS ENUM ('BHW','ADMIN')`, convert existing `MIDWIFE` accounts to `ADMIN` or deactivate them, swap the column type, drop the old type.
2. Remove `MIDWIFE` branches from `requireRole.js`, `zoneAccess.js`, routes, and Zod schemas.
3. Delete Midwife Bruno tests (`*-forbidden-midwife.bru`). Add Admin read-only tests.
4. Keep `admin1`, `bhw1`, `bhw2` for the local test stack only. Production starts with one Admin created at first run (section 13.1).

---

## 5. UI/UX redesign

v1 used a navy "folder tabs" look built for a desk. v2 gets a new design built for one situation: a BHW standing at a gate in the afternoon sun, phone in one hand, a household talking at the same time.

### 5.1 Design direction: "Same codes as the paper"

The BHW already knows the paper form by heart: `HG`, `RC`, `Lv III`, `PSAC`. v1 hid those codes behind long dropdown labels. v2 puts them up front. Every coded field becomes a grid of large code chips, the same codes written on paper, with the full label in small text under each code. Screen, paper, and legend share one vocabulary. A BHW who switches to paper during an outage writes the same thing.

This chip grid is the one memorable element of the app. Everything around it stays quiet.

### 5.2 Tokens

The neutral, status, spacing, and shape values follow the public Atlassian Design System tokens (`@atlaskit/tokens`, Apache 2.0). They are plain CSS variables, no package is installed. The blue, logo, and font are ours.

Color (high contrast for outdoor glare: body text 7:1 or better, status text 4.5:1 or better):

| Name | Hex | Job |
| --- | --- | --- |
| Blue | `#0A4FC2` | Primary. Actions, selected chip, links, selected tab. Hover `#083F9B`. Soft fill `#E9F2FE` for the selected menu item, card, or button group. |
| Amber | `#FFF5DB` | Saved on phone and waiting to sync, with `#9E4C00` text. Token name `--yellow`. |
| Emerald | `#4C6B1F` | Synced, active, done steps. Soft fill `#EFFFD6`. |
| Paper | `#FFFFFF` | Page background, cards, bars, inputs |
| Page | `#F8F8F8` | Sunken areas: board columns, table headers, sign-in background |
| Ink | `#292A2E` | Text |
| Muted | `#505258` | Secondary text |
| Mist | `#F0F1F2` | Tracks and soft fills |
| Rule | `#DDDEDD` | Card borders and row lines |
| Brick | `#AE2E24` | Errors and conflicts only |

Programme colors come from the Naga City logo (`web/public/naga-logo.svg`, a vector with a transparent background; the white-background PNG is not used) and encode masterlists on list tiles and resident badges only: senior citizens purple `#432373`, under five teal `#00C8C8`, pregnant red-orange `#F63A1F`, PWD yellow `#FFCA0A`. Each has a tint for fills and a darker ink for text (see `tokens.css`).

Measured contrast (T06 test): Ink on Paper, Mist, and Yellow is 7:1 or better, and white on Blue is 7:1 or better. White on Brick is 6.6:1 (AA), so keep Brick text bold. Programme ink on tint is 4.5:1 or better.

Type:

- Google Sans (SIL Open Font License, via `@fontsource/google-sans`). One family for the whole app. Tabular figures on for household numbers, PhilHealth IDs, and dates.
- Sizes: 16 px body, 20 px chip codes, 13 px chip labels, 24 px screen titles (28 px on desktop), 16 px group titles, 14 px in tables with a mouse. Weights 400 and 700 only.
- Sentence case everywhere. No all-caps labels.
- Print stylesheet keeps Arimo to match the paper form (section 9).

Shape and spacing:

- 8 px spacing grid.
- Layout: a 56 px bar with the logo, sync state, and Add household. Phones have a docked tab bar. From 768 px a left menu shows an icon over each label, and from 1280 px it is 240 px wide with full rows. Screens one level down show a back link above the title.
- White page and white cards with a 1 px border. No gradients.
- 8 px radius on cards, 6 px on buttons, fields, and chips, 4 px on status labels, 12 px on dialogs, round initial avatars in one grey.
- Round shows a board: To visit, Not home, and Done as columns from 768 px, stacked on phones.
- A household shows its members first and its details in a side panel from 1024 px.
- Compact mode: on computers with a mouse, lists, tables, menus, and standard buttons are 40 px tall. Touch screens keep 48 px. Chips and form action bars stay at 48 px or more everywhere.
- Home shows, in order: resident search, the four list counts, the round with a progress bar, and the zones.
- Chips: 64 px tall minimum, 6 px radius, 1 px grey border on white when unselected, solid Blue with white text when selected.
- Buttons: 48 px tall, and full width on phones for the main action. Variants: Blue (default), white with a border (outline), Amber (accent), Brick (destructive).
- Shadows: a small one on board cards and the sign-in card, a larger one on dialogs and toasts. Print has none.

Motion: one moment only. When a record syncs, its Yellow chip turns Blue. Respect `prefers-reduced-motion`.

### 5.3 Navigation (phone)

The screens say "Zone", not "Purok" (migration 008). Older text in this plan still says purok.

Bottom bar, 5 tabs:

```
+------------------------------------+
|  Round 2027 Q1        [Offline] 3  |  <- header: round name, sync badge, pending count
|------------------------------------|
|  To visit (42)  Not home (5)  Done |  <- segmented filter
|  ---------------------------------  |
|  Purok 1, Riverside St.            |
|  [ ] 202611-BHCT-00012  Dela Cruz  |
|  [ ] 202611-BHCT-00013  Santos     |
|  ...                               |
|------------------------------------|
|Home |Households|Residents|Lists|Me|  <- bottom nav
+------------------------------------+
```

- Home: resident search, list counts, the open round, and zones. Visit households opens the Round screen (drawn above). Tablets and desktop also have Round in the left menu.
- Households: search and browse all households in assigned puroks. New household button here.
- Residents: the resident list and archive. A BHW can view and edit every resident field here. Needs a connection.
- Lists: masterlists, by programme color.
- Me: sync now, last sync, Needs attention, password, PIN, install app, logout.

Admin on tablets and desktop gets a left menu, and a menu sheet on phones: Rounds, Households, Residents, Lists, Users, Devices, Audit.

### 5.4 Code chip input

```
Educational attainment
+--------+--------+--------+--------+
|   N    |   PS   |   ES   |   EU   |
|  None  |Pre-sch.|Elem st.|Elem un.|
+--------+--------+--------+--------+
|   EG   |   HS   |   HU   |  [HG]  |  <- selected: green fill
|Elem gr.|HS stud.|HS und. |HS grad.|
+--------+--------+--------+--------+
| ...                               |
```

- 4 columns on phones, 6 from 720 px.
- Long lists (education 15, religion 17) show a filter box above the grid. Typing "hs" narrows the chips.
- Chips follow the paper legend order.
- Religion chips show the name, since the paper uses names (section 9).
- Keyboard: arrow keys move between chips, Space selects. Each grid is a `radiogroup`.

### 5.5 Household screens

- Household card: household number, head's name, purok, member count, last visit, sync state.
- Member cards inside: name, relation number, age (`36y 7m`), age group chip, programme badges.
- Encode wizard: 4 steps (Household, Members, Member detail, Review) with a step bar at the top. Each step saves to the phone on every change.
- Revisit screen (section 8.4): each member card has No change, Update, Left household as three equal buttons.
- Review step: a mini version of the paper form row for each member, so the BHW checks it the way they check paper.

### 5.6 Sync states

| State | Look | Words |
| --- | --- | --- |
| Saved on phone | Yellow chip | "Saved on phone" |
| Syncing | Yellow chip, spinner | "Sending" |
| Synced | Blue chip | "Synced" |
| Conflict | Brick chip | "Needs your check" |

Header badge shows Online or Offline plus the count waiting to sync. Tapping it opens Me, sync section.

### 5.7 Words on screen

- Buttons name the action: "Save household", "Mark not home", "Add member". The toast repeats it: "Household saved on phone".
- Errors say what to fix: "Enter the LMP date. It is required when Pregnant is Yes."
- Empty states give the next step: "No households to visit in Purok 2. Pick another purok above."
- Taglish allowed in help text if the BHWs prefer it. Decide after the first user test.

### 5.8 Accessibility floor

- WCAG 2.2 AA minimum, AAA contrast for body text.
- Visible focus ring: 3 px Blue outline with 2 px offset.
- Every chip and button 48 px or larger.
- Works at 200 percent text zoom without horizontal scroll.
- No information carried by color alone. Sync states carry words.

### 5.9 Component library: shadcn/ui

The repo already has `web/components.json` (style `new-york`, icon library `lucide`) and the shadcn helpers (`clsx`, `class-variance-authority`, `tailwind-merge`). v2 commits to it.

- shadcn/ui (MIT) copies component source into `web/src/components/ui/`. The code lives in the repo, so there is no locked-in package and every component takes the section 5.2 tokens.
- Built on Radix UI primitives (MIT): keyboard support, focus handling, and ARIA roles come built in.
- Theme: map the 5.2 tokens to shadcn CSS variables in `web/src/index.css` (`--background` Paper, `--foreground` Ink, `--primary` Blue, `--destructive` Brick, `--muted` Mist, `--radius` 12px). Add `--pending` for Yellow.
- Tailwind: use the current shadcn CLI. If it needs Tailwind v4, upgrade Tailwind in T06 before adding components.

Replace the v1 hand-made components:

| v1 file | shadcn/ui replacement |
| --- | --- |
| `Button.jsx` | `button` (add `size="field"`, 56 px tall) |
| `Card.jsx` | `card` |
| `Modal.jsx`, `ChangePasswordDialog.jsx` | `dialog`, `alert-dialog` for destructive confirms |
| `Table.jsx`, `Pagination.jsx` | `table`, `pagination` |
| `Toast.jsx` | `sonner` |
| `Alert.jsx` | `alert` |
| `Skeleton.jsx` | `skeleton` |
| `Avatar.jsx` | `avatar` |
| `Breadcrumb.jsx` | `breadcrumb` (desktop only) |
| `Stepper.jsx` | Custom, built from `progress` and plain buttons |
| `Form.jsx` | `form` (react-hook-form + `@hookform/resolvers/zod`, schemas from `packages/shared`) |
| New: code chips | `toggle-group` (type `single`) styled as the 5.4 chip grid, wrapped in `ChipGroup.jsx` |
| New: filter box above chips, household search | `input`, `command` |
| New: Me menu, Admin sidebar on phones | `sheet` |
| New: To visit / Not home / Done filter | `tabs` |
| New: sync and programme badges | `badge` with `pending`, `synced`, `conflict`, and programme variants |

Rules:

- Use a shadcn component before writing a custom one. Custom components compose shadcn parts.
- Do not edit generated files in `components/ui/` for one screen's needs. Add a variant in the component or wrap it.
- Keep `components/ui/` diff-friendly: note each local change at the top of the file.

### 5.10 Icons: lucide-react only, one icon per meaning

- One icon set: `lucide-react` (ISC). No other icon packs, no inline SVG icons, no icon fonts.
- One style: `strokeWidth={2}`, sizes 20 px in buttons and lists, 24 px in the bottom nav. Color inherits text color.
- One icon per meaning. All icons come from `web/src/lib/icons.js`, a map from meaning to icon. Screens import `Icon.Sync`, never `RefreshCw` direct. A lint rule blocks direct `lucide-react` imports outside `icons.js`.
- Icons always sit next to a text label, except in compact table actions where the button gets an `aria-label` and a tooltip.
- Programme badges (Senior, Under five, Pregnant, PWD) use color plus text, no icon. The list tiles on Home and Lists use an icon.

Icon map:

| Meaning | lucide icon |
| --- | --- |
| Home (nav) | `LayoutGrid` |
| Round (nav) | `Route` |
| Households (nav) | `House` |
| Residents (nav) | `Contact` |
| Lists (nav) | `ListChecks` |
| Me (nav) | `CircleUser` |
| Add household | `HousePlus` |
| Add member | `UserPlus` |
| Edit, Update | `Pencil` |
| No change | `Check` |
| Left household | `UserMinus` |
| Not home | `DoorClosed` |
| Visited | `DoorOpen` |
| Search | `Search` |
| Filter | `ListFilter` |
| Print | `Printer` |
| Sync now | `RefreshCw` |
| Online | `Wifi` |
| Offline | `WifiOff` |
| Saved on phone | `Smartphone` |
| Synced | `CircleCheck` |
| Needs your check | `TriangleAlert` |
| Error | `CircleAlert` |
| Info | `Info` |
| Deactivate, archive | `Archive` |
| Restore | `ArchiveRestore` |
| History | `History` |
| Users (admin) | `Users` |
| Devices (admin) | `MonitorSmartphone` |
| Revoke device | `ShieldOff` |
| Password, PIN | `KeyRound` |
| Install app | `Download` |
| Log out | `LogOut` |
| Back | `ChevronLeft` |
| Next, open item | `ChevronRight` |
| More actions | `EllipsisVertical` |
| Close | `X` |
| Help | `CircleHelp` |
| Senior citizens tile | `PersonStanding` |
| Under-five tile | `Baby` |
| Pregnant women tile | `HeartPulse` |
| Persons with disability tile | `Accessibility` |

Add a row here before using a new icon. Same meaning, same icon, on every screen.

### 5.11 No emojis

- No emojis anywhere: UI text, toasts, empty states, print output, code comments, docs, commit messages, seed data.
- Status and meaning come from icons in 5.10 plus words.
- Check: `npm run lint:no-emoji` scans `web/`, `api/`, `packages/`, `docs/`, and `*.md` for emoji code points (Unicode Extended_Pictographic) and fails on any match. Runs in web-build.

### 5.12 Design review gate

Before T09 starts, Claude Code (T07) builds a static style page at `/design` showing tokens, chips, cards, sync states, every shadcn component in use, the full icon map, and the 4 phone screens, and saves Playwright screenshots at 360 x 800 to `docs/design/`. You approve or change the direction there. This is a human checkpoint.

### 5.13 Help and first-run tour

Two parts. Both work offline and need no new dependency.

**Help page (`/help`)**
- Reachable from the Me screen for both roles. Icon `Help` from 5.10.
- One short topic per job: add a household, run a visit round, work offline, fix items that need attention, print the form. Admin sees its own topics: manage users, masterlists, rounds.
- Each topic has 3 to 6 numbered steps, one sentence each.
- Text lives in `packages/shared/src/help.js` as plain data (id, title, roles, steps). Web renders it. No copy in components.
- The service worker precaches the app shell, so the page opens in airplane mode.
- Screenshots are a later addition. They must be made from generated data only.

**First-run tour (T45b)**
- Starts once after the first successful sign-in on a device. Skippable at every step. Replay from the Me screen: "Replay tour".
- BHW tour: 6 steps (Visit households, Households, Add household, sync badge, Needs attention, Help). Admin tour: 4 steps (Masterlists, Users, sync badge, Help).
- No tour library. One card at the bottom of the screen shows the step, and the target element (a `data-tour` attribute on a nav link or the sync badge) gets an outline. A step whose target is not on screen shows without an outline. Step text is one or two short sentences, kept in `packages/shared/src/help.js`.
- Respect reduced motion. Tap targets 48 px. Focus moves to the step card and returns on close.
- The "tour seen" flag is a column on `users` (`tour_seen_at`), set by `PATCH /api/me/tour`. The API stays stateless. A copy in local storage keeps the tour hidden offline.
- The tour never writes resident data. Marking it seen is a user setting and still runs in `withTransaction()`.
- Practice mode with sample households is out of scope for v2.

---

## 6. PWA setup

### 6.1 Manifest (`vite-plugin-pwa`)

- `name`: Barangay Tinago Health Center
- `short_name`: BHC Tinago
- `display`: standalone
- `orientation`: portrait
- `start_url`: `/`
- `theme_color` and `background_color` from the current brand.
- Icons: 192, 512, and 512 maskable PNG from `web/public/naga-logo.svg`.

### 6.2 Service worker caching

| Content | Strategy |
| --- | --- |
| App shell (HTML, JS, CSS, fonts, icons) | Precache at install |
| Code lists (`/api/lookups`) | Stale-while-revalidate |
| Resident and household data | Not cached by the service worker. Dexie owns it. |
| Auth endpoints | Network only |

- Use `registerType: 'prompt'`. Show "Update available, reload" instead of silent updates mid-encoding.
- Service workers need HTTPS. `localhost` is exempt for development. Keep the existing self-signed cert flow for LAN tests.

### 6.3 Install prompt

- Android Chrome: capture `beforeinstallprompt`, show an "Install app" button.
- iOS Safari: show a one-time hint, "Share, then Add to Home Screen".

---

## 7. Offline data and sync

### 7.1 Local database (Dexie)

Tables:

| Table | Key | Content |
| --- | --- | --- |
| `households` | `uuid` | Household rows for the BHW's puroks |
| `residents` | `uuid` | Resident rows, with `household_uuid` |
| `conditions` | `[resident_uuid+code]` | Medical history |
| `lookups` | `name` | All code lists |
| `outbox` | auto id | Pending changes, in order |
| `meta` | `key` | `last_pull_cursor`, `device_id`, `user_id` |

### 7.2 Server schema changes

Add to `households` and `residents`:

- `uuid uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()`. The phone generates it with `crypto.randomUUID()` and sends it.
- `row_version integer NOT NULL DEFAULT 1`. Trigger bumps it on every update.
- `last_device_id text`.

New table `sync_ops`:

- `op_id uuid PRIMARY KEY` (from the phone)
- `user_id`, `device_id`, `received_at`, `result jsonb`

The server checks `op_id` first. A replayed op returns the stored result and changes nothing. This makes every push safe to retry.

New table `devices`:

- `id uuid`, `user_id`, `label`, `last_seen_at`, `revoked_at`.

### 7.3 Household number while offline

The format `yyyymm-FacilityCode-00000` needs a server sequence. Two phones offline cannot pick the next number safely.

- Offline: the household gets a temporary label `PENDING-<first 8 chars of uuid>`.
- On sync: the server assigns the real `household_no` and returns it.
- The phone replaces the label. Printouts made before sync show the pending label and a "Not yet synced" mark.

### 7.4 Outbox and push

1. Every create, update, deactivate, or restore writes the change to Dexie and adds an outbox entry `{op_id, entity, uuid, action, payload, base_version}` in one Dexie transaction.
2. The sync worker sends outbox entries in batches of 50 to `POST /api/sync/push`.
3. Server handles each op inside `withTransaction()`, so audit triggers still stamp `created_by` and write `change_log`.
4. Results per op: `applied`, `duplicate_op`, `conflict`, `rejected` (validation or duplicate resident).
5. Phone removes `applied` and `duplicate_op` entries. `conflict` and `rejected` go to the Needs Attention list.

### 7.5 Pull

- `GET /api/sync/pull?since=<cursor>` returns rows changed in the BHW's puroks since the cursor, including deactivations.
- Cursor = highest `change_log.id` seen. The change log already exists and is append-only, so it works as an ordered feed.
- First login on a device runs a full pull of assigned puroks.

### 7.6 When sync runs

- On app open, if online.
- On the browser `online` event.
- Every 2 minutes while the app is open and online.
- Background Sync API where supported (Chrome on Android). iOS Safari lacks it, so the three triggers above cover iOS.
- Manual "Sync now".

### 7.7 Conflict rules

| Case | Rule |
| --- | --- |
| Update with `base_version` equal to server `row_version` | Apply |
| Update with an older `base_version`, different fields changed | Merge field by field, apply |
| Update with an older `base_version`, same field changed | Conflict. BHW picks "Keep mine" or "Keep server" |
| Create hits the exact-duplicate index (name + birth date) | Rejected. Show the existing resident, offer to open it |
| Fuzzy duplicate from `find_possible_duplicates()` | Applied, flagged for BHW review |
| Second household head | Rejected with field error |
| Purok no longer assigned to the BHW | Rejected. Admin reassigns or the BHW hands off |

No silent overwrite. Every conflict lands in front of a person.

### 7.8 Offline validation

- Port the Zod schemas to a shared `packages/shared` folder used by both API and web. Same rules on the phone and the server.
- Mirror the database CHECK rules in Zod: pregnancy female only, LMP required when pregnant, FP fields women only, "Others (specify)" text required, PhilHealth ID 12 digits.
- Local duplicate check against Dexie before save. Server check again on push.

### 7.9 Offline login and data protection (RA 10173)

- First login needs a connection. The server issues a session and a device record.
- The BHW sets a 6-digit PIN for the device.
- A key derived from the PIN (PBKDF2, Web Crypto) encrypts resident fields in Dexie with AES-GCM.
- Offline unlock with PIN works for up to 7 days since the last online login. After 7 days, the app requires an online login.
- 5 wrong PINs wipe local data. Unsynced outbox entries stay encrypted and upload after a successful online login.
- Logout on a phone with unsynced data warns first, then wipes after sync or on confirm.
- Admin "Revoke device" sets `revoked_at`. On next contact, the app wipes local data.
- Session lifetime online stays 8 hours (`SESSION_HOURS`).

---

## 8. House-to-house visit rounds

BHWs go house to house every quarter or every year. They confirm each household, update what changed, add new members, and mark members who left or died. The system treats each sweep as a visit round.

### 8.1 Rounds

- Admin opens a round: name (for example "2027 Q1" or "2027 Annual"), type (quarterly or annual), start date, end date, puroks covered.
- One open round per purok at a time.
- Admin closes the round after the end date. Closing locks the round's visit records. Late visits go to the next round.

New table `visit_rounds`:

| Column | Notes |
| --- | --- |
| `id`, `uuid` | |
| `name` | "2027 Q1" |
| `round_type` | `QUARTERLY` or `ANNUAL` |
| `starts_on`, `ends_on` | |
| `status` | `OPEN`, `CLOSED` |
| `zone_ids` | Puroks covered |
| `opened_by`, `closed_by`, timestamps | Audit stamps, same triggers as other tables |

### 8.2 Household visits

Today `households.date_of_visit` holds one date. Rounds need one visit per household per round.

New table `household_visits`:

| Column | Notes |
| --- | --- |
| `id`, `uuid` | Phone generates `uuid` offline |
| `household_id`, `round_id` | UNIQUE (`household_id`, `round_id`) |
| `date_of_visit` | yyyy-mm-dd, prints on the form |
| `visit_quarter` | Generated from the date, ticks the quarter box on the form |
| `visited_by` | BHW user id |
| `outcome` | `VISITED`, `NOT_HOME`, `REFUSED`, `MOVED_AWAY`, `HOUSE_VACANT` |
| `attempts` | Count of tries, for not-home follow-ups |
| `notice_given` | Privacy notice read to the household (13.5) |
| `snapshot` | jsonb copy of the household and all active members as confirmed on this visit |
| `notes` | Free text |

Migration: copy each existing `households.date_of_visit` into a visit under a round named "Initial profiling". Keep `households.date_of_visit` as `last_visit_date`, updated by trigger.

The `snapshot` lets the system reprint the form exactly as it stood on any past visit, after later rounds change the data.

### 8.3 Member changes during a visit

Reason codes for leaving the household replace free-text deactivation:

| Code | Meaning | Effect |
| --- | --- | --- |
| `DECEASED` | Died | Deactivate, date of death required |
| `MOVED_OUT_BRGY` | Left the barangay | Deactivate |
| `TRANSFERRED_HH` | Moved to another household in the barangay | Move resident to the other household, history kept |
| `DUPLICATE` | Entered twice | Deactivate, link to the kept record |
| `DATA_REQUEST` | Resident asked for removal (13.5) | Deactivate |

New members: newborns, new spouses, relatives moving in. Added the same way as in the encode wizard. Duplicate checks run first, so a person moving between households gets transferred, not entered twice.

### 8.4 Revisit flow on the phone

1. Round list: BHW sees households in assigned puroks for the open round, grouped by status: To visit, Not home, Done.
2. Sort by address or purok. Search by household number or head's name.
3. Open a household. Pick the outcome. "Not home" saves and moves it to the Not home list.
4. "Visited" opens a review screen pre-filled with last data. Each member shows as a card with three buttons: No change, Update, Left household.
5. "Update" opens only that member's fields. Changed fields get highlighted.
6. "Add member" at the bottom.
7. Household fields (water source, toilet facility, 4Ps) shown once, with No change or Update.
8. Save. The visit, member changes, and snapshot go to the outbox as one group.

Most houses take one tap per member when nothing changed. That keeps a full round fast.

### 8.5 Prompts at revisit

The phone checks these against the visit date and asks the BHW to confirm:

| Check | Prompt |
| --- | --- |
| Pregnant with LMP over 42 weeks ago | "Pregnancy outcome?" Delivered (add newborn), or other outcome. Clears pregnancy. |
| Age group changed since last visit | Shows the new group, for example PSAC to SAC. No input needed, age is computed. |
| Woman turned 15 or 50 | Shows or hides the WRA family planning fields. |
| FP status on last visit was `NA` | Suggests `CU` if still using. |
| PhilHealth ID blank | Reminder to ask. |
| Member turned 60 | Notice: now on the senior citizen masterlist. |

### 8.6 Offline

- At round start the phone pulls the round and its household list along with the usual data (7.5).
- Dexie adds `visit_rounds` and `household_visits` tables.
- A visit and its member changes share one outbox group. The server applies the group in one transaction. Either all of it lands or none.
- Two BHWs visiting the same household in the same round: the unique key rejects the second visit. It lands in Needs Attention with both versions side by side.

### 8.7 Progress tracking

- Admin dashboard per round: per purok, counts of To visit, Visited, Not home, Refused, Moved away. Percent done.
- BHW home screen: own counts for the open round.
- Changes summary per round: new members, deaths, moved out, new pregnancies, new PWD, new seniors. Prints on one page for the barangay report.

### 8.8 Reports by round

- Masterlists take a round filter. "As of" uses the round's end date, so senior citizen and under-five counts match the round.
- Quarter comparison: counts per age risk group, per purok, round against round.
- Exports keep the existing CSV feature, with the round name in the file name.

### 8.9 Printing for rounds

- Filled form for one visit: `/print/visit/:uuid`, rendered from the visit snapshot. Date of Visit and the quarter box come from the visit.
- Batch print for paper fallback: `/print/round/:id/zone/:zone_id`. One pre-filled form per household from the latest data. The BHW corrects by pen on site and encodes later. Uses the same template as section 9.
- Household number stays the same across rounds. The `yyyymm` part shows the month of first profiling.

---

## 9. Printable Household Profiling Form

### 9.1 Source of truth

The scan of the paper form sits at `docs/forms/household-profiling-form-scan.jpg`. The print template copies it: page size, orientation, header block, column order, two-row headers, red required-field headers, row count, confidentiality line, and legends.

Measurements below come from the scan. Page size is confirmed as 8.5 x 13 in. Before coding, check table width and data row height on the original paper with a ruler. Adjust the mm values if they differ by more than 1 mm.

### 9.2 Page

- Size: 8.5 x 13 in long bond (216.9 x 330.2 mm), landscape. Confirmed on the original paper.
- Margins: 10 mm all sides.
- Table width: 310.2 mm.
- CSS: `@page { size: 330.2mm 215.9mm; margin: 10mm; }`

### 9.3 Vertical layout (top to bottom)

| Band | Content | Approx. height |
| --- | --- | --- |
| Title | HOUSEHOLD PROFILING FORM, bold, centered | 8 mm |
| Meta block, left | Instructions link (copy URL from the paper), Municipality/City/District ____, Province ____ | 22 mm |
| Meta block, center | Interviewed by ____, Reviewed by ____ | same band |
| Meta block, right | 1. Date of Visit (yyyy-mm-dd), then First Quarter, Second Quarter, Third Quarter, Fourth Quarter with tick boxes | same band |
| Table header | Two header rows plus a hint row (section 9.4) | 29 mm |
| Data rows | 13 rows | 6.4 mm each, 83 mm total |
| Confidentiality line | Italic, one line, full width | 5 mm |
| Legends | Centered "Legends:" title, then 9 legend blocks side by side | 50 mm |

### 9.4 Table columns (left to right, exact paper order)

Widths are estimated from the scan and scaled to a 310.2 mm table. Headers marked * print in dark red, as on the paper.

| # | Header on paper | Hint text under header | Width (mm) | Printed value |
| --- | --- | --- | --- | --- |
| 1 | Date of Visit* | (yyyy-mm-dd) | 11.4 | `2026-11-30` |
| 2 | Household No.* | (yyyymm-Facility Code-No.(00000)) | 12.7 | `202611-BHCT-00012` or `PENDING-xxxxxxxx` |
| 3 | Barangay* | | 10.1 | `Tinago` |
| 4 | Name of Household Members*, Last Name* | Group hint spans cols 4 to 6: "(Please provide the names of the members of the household starting from the household head followed by spouse, son/daughter (eldest to youngest), and other members)" | 26.0 | Last name |
| 5 | First Name* | | 26.0 | First name |
| 6 | Middle Name* | | 25.9 | Middle name |
| 7 | Relationship of members to HH Head* | | 10.8 | Number `1` to `5`. For 5, add the relation: `5 - Nephew` |
| 8 | Date of Birth* | Write the birthday in this date format: yyyy-mm-dd | 13.5 | `1990-04-12` |
| 9 | Age in years and months* | | 9.4 | `36y 7m` |
| 10 | Sex* | | 7.4 | `M` / `F` |
| 11 | Civil Status* | | 9.4 | `M`, `S`, `W`, `SP`, `C` |
| 12 | Educational Attainment | | 9.4 | Code, for example `HG` |
| 13 | Religion | | 7.4 | Full name, for example `Roman Catholic`. The paper legend lists names, not codes. |
| 14 | Ethnicity | IPs or Non-IPs | 7.4 | `IP` / `Non-IP` |
| 15 | 4Ps member?* | Yes/NO. If Yes, Pls indicate 4Ps Household ID No. | 8.8 | `No` or `Yes - <4Ps ID>` |
| 16 | Philhealth ID Number | | 8.0 | 12 digits, 6 pt, wraps to 2 lines |
| 17 | Membership | M - Member, D - Dependent | 7.4 | `M` / `D` |
| 18 | Philhealth Category | DC - Direct Contributors, IC - Indirect Contributors, U - (see open items) | 7.4 | `DC` / `IC` |
| 19 | Medical History* | HPN - Hypertension, DM - Diabetes, TB - Tuberculosis, O - Others (pls. specify) | 9.4 | `HPN, DM` or `O - Asthma` |
| 20 | Classification by Age/Health Risk Group* | | 10.8 | `N`, `I`, `PSAC`, `SAC`, `Ad`, `A`, `SC` |
| 21 | Last Menstrual Period | If Pregnant, Write the LMP in this date format: yyyy-mm-dd | 12.1 | `2026-09-02` or blank |
| 22 | If Women of Reproductive Age (WRA): Using any FP method? Y/N | Group header spans cols 22 to 24 | 9.4 | `Y` / `N`, blank for men and women outside 15 to 49 |
| 23 | Family Planning Method used | | 8.8 | Code, for example `IMP` |
| 24 | FP Status (if applicable)* | | 9.4 | `NA`, `CU`, `CM`, `CC`, `DO`, `R` |
| 25 | Type of Water Source* | | 8.8 | `Lv I`, `Lv II`, `Lv III`, `O` |
| 26 | Type of Toilet Facility* | | 7.4 | `P`, `PF`, `VIP`, `WS`, `OH`, `OP`, `WO` |
| 27 | OCCUPATION | | 15.7 | Free text |

Mapping notes:

- The paper repeats Date of Visit, Household No., Barangay, 4Ps, Water Source, and Toilet Facility on every member row. The database stores them once on the household. The print template copies the household value into each member row.
- Relationship prints as the number from the legend. Map `HEAD` to 1, `SPOUSE` to 2, `SON` to 3, `DAUGHTER` to 4, `OTHER` to 5.
- Water source codes print as the paper writes them (`Lv I`), not the database code (`LV1`). Keep a `print_code` map in the shared module.
- Age risk group prints `Ad` for adolescent, matching the paper. The database code stays `AD`.
- Member order follows the hint: head, spouse, then children eldest to youngest, then others. Sort by relation number, then birth date ascending.
- PWD has no column on the paper. The printed form stays identical to the paper. PWD data stays in the app and on the PWD masterlist printout.

### 9.5 Legend blocks (bottom, left to right)

Reproduce the text as printed on the paper, including its abbreviations.

1. Members of Household: 1 - Head, 2 - Spouse, 3 - Son, 4 - Daughter, 5 - Others, specify relation
2. Sex/Gender: M - Male, F - Female
3. Civil Status: M - Married, S - Single, W - Widow/er, SP - Separated, C - Cohabitation
4. Educational Attainment (2 sub-columns): N - None, PS - Pre-school, ES - Elem Student, EU - Elem Undergrad, EG - Elem Graduate, HS - HS Student, HU - HS Undergrad, HG - HS Graduate, SH - Senior H/S, ALS - Adv Learning System, V - Vocational Course, CS - College Student, CU - College Undergrad, CG - College Graduate, PG - Postgrad/Masteral/Doctorate
5. Religion (3 sub-columns): Roman Catholic, Christian, INC, Catholic, Islam, Baptist, Born Again Christian, Buddhism, Church of God, Jehovahs Witness, Protestant, Seventh Day Adventist, LDS-Mormons, Evangelical, Pentecostal, Unknown, Others (pls. Specify)
6. Classification by Age/Health Risk Group: N - Newborn (0-28 days), I - Infant (29 days-1 y/o), PSAC - 1-4 y/o, SAC - School Age (5-9 y/o), Ad - Adolescent (10-19 y/o), A - Adult (20-59 y/o), SC - Senior Citizen
7. Family Planning Method (3 sub-columns): COC, POP, Injectables, IUD, Condom, LAM, BTL, Implant, SDM, DPT, Withdrawal, Others (pls. specify)
8. Family Planning Status: NA - New Acceptor, CU - Current User, CM - Changing Method, CC - Changing Clinic, DO - Dropout, R - Restarter
9. Type of Water Source: Lv I - Point Source, Lv II - Communal faucet system or stand posts, Lv III - Waterworks system or individual house connection, O - For doubtful sources, open dug well etc.
10. Type of Toilet Facility, two sub-columns. Sanitary Toilet: P - Pour/flush toilet connected to septic tank, PF - Pour/flush toilet connected to septic tank and to sewerage system, VIP - Ventilated improved pit latrine (VIP) or composting toilet. Unsanitary Toilet: WS - Water-sealed connected to open drain, OH - Overhung Latrine, OP - Open-pit Latrine, WO - Without toilet

Legend source: build the legend text from a `paper_label` field in the shared code-list module. Keep `label` for the app screens. This keeps the app readable and the print identical to the paper.

### 9.6 Confidentiality line

Print in italic, full width, between the table and the legends, word for word from the paper (RA 11315 Section 10 and the Data Privacy Act of 2012 notice).

### 9.7 Styling rules

- Units in `mm` and `pt` only. No `px` or `rem` in the print stylesheet.
- `table-layout: fixed` with a `<colgroup>` holding the 27 widths from 9.4.
- Font: Arimo or Liberation Sans (open source Arial metrics, closest to the scan). Headers 7 pt bold, hint text 6 pt, cell values 7 pt, legends 6.5 pt.
- Header text with * in dark red `#9b1c1c`. Everything else black. On black-and-white printers the red prints as dark gray, same as photocopies of the paper.
- Borders: 0.5 pt black on all cells. 1 pt outer border.
- Header cells: vertical-align middle, centered, wrapping allowed. Data cells: vertical-align middle, 7 pt, single line with ellipsis, except PhilHealth ID and Occupation which wrap.
- Empty rows: pad to 13 rows per page. A household with more than 13 members continues on page 2 with the full header repeated (`thead { display: table-header-group; }`), meta block repeated, legends on the last page only.
- Quarter tick box: fill the box matching `visit_quarter`.
- Interviewed by: BHW full name. Reviewed by: `reviewed_by_name` or a blank line.
- Hide all app chrome with `@media print`.

### 9.8 Routes

- `/print/household/:uuid`: filled form from the latest data, works offline from Dexie.
- `/print/visit/:uuid`: filled form as it stood on a past visit (8.9).
- `/print/household/blank`: empty form with all headers, hints, and legends for paper fallback during outages.
- Both use the browser print dialog. "Save as PDF" gives a PDF. No PDF library.

### 9.9 Print check

1. Print the blank form on 8.5 x 13 long bond paper. Lay it over the paper form against a window. Column lines match within 1 mm.
2. Print a household with 15 members. Page 2 repeats header and meta block. Legends appear once.
3. Print a woman aged 30 using an implant, pregnant, with HPN. Columns 19 to 24 fill correctly.
4. Print a man aged 40. Columns 21 to 24 stay blank.
5. Print from Chrome Android, Chrome desktop, and Firefox desktop. Set scale to 100 percent and paper to 8.5 x 13 in each. Add it as a custom paper size in the printer driver if missing. Long bond is not a browser default, and picking Legal shifts the layout.

---

## 10. Categorizations kept

No code list changes. The same tables feed the app, the offline cache (`/api/lookups`), and the printed legends.

| Code list | Values |
| --- | --- |
| Relation to head | Head, Spouse, Son, Daughter, Others (specify) |
| Civil status | M, S, W, SP, C |
| Educational attainment | N, PS, ES, EU, EG, HS, HU, HG, SH, ALS, V, CS, CU, CG, PG |
| Religion | RC, CHR, INC, ISL, BAP, BAC, BUD, COG, JW, PRO, SDA, LDS, EVA, PEN, UNK, OTH |
| Ethnicity | IP, Non-IP |
| PhilHealth membership / category | Member, Dependent / Direct, Indirect |
| Medical history | HPN, DM, TB, Others (specify) |
| FP method | COC, POP, INJ, WD, IUD, CON, LAM, BTL, IMP, SDM, DPT, OTH |
| FP status | NA, CU, CM, CC, DO, R |
| Water source | LV1, LV2, LV3, O |
| Toilet facility | P, PF, VIP (sanitary), WS, OH, OP, WO (unsanitary) |
| Disability type (PDAO) | LD, SPEECH, PHYS, ORTHO, VISUAL, DHH, INTEL, PSYCHO, MENTAL, CANCER, RARE |
| Age / health risk group | N 0 to 28 days, I under 1 y, PSAC 1 to 4, SAC 5 to 9, AD 10 to 19, A 20 to 59, SC 60+ |
| Masterlists | Senior citizen, Under five, Pregnant, PWD |

Differences found between the paper legends and the schema:

| Item | Paper | Schema | Action |
| --- | --- | --- | --- |
| Religion | Lists "Catholic" apart from "Roman Catholic" | No separate Catholic | Add `CAT` Catholic, or confirm it is a print error |
| PhilHealth category | DC, IC, and a third code "U" | DIRECT, INDIRECT only | Add `U` once its meaning is confirmed (likely Unknown) |
| Relationship | Numbers 1 to 5 | Enum names | Print map only, no schema change |
| Water source | Lv I, Lv II, Lv III, O | LV1, LV2, LV3, O | Print map only |
| Age group | Ad | AD | Print map only |

Port `age_risk_group()` and the masterlist rules to a shared JS module so the phone computes them offline. Unit tests compare JS output against the SQL functions for 1,000 generated birth dates.

---

## 11. Podman, database, and hosting

### 11.1 Files

- Rename `api/Dockerfile` to `api/Containerfile` and `nginx/Dockerfile` to `nginx/Containerfile`.
- Rename `docker-compose.yml` to `compose.yaml`. Keep the same three services: `db`, `api`, `nginx`.
- Rename `.dockerignore` to `.containerignore`.
- Use full image names: `docker.io/library/postgres:16-alpine`, `docker.io/library/node:20-alpine`, `docker.io/library/nginx:alpine`. Podman does not assume Docker Hub.
- Add `:Z` to bind mounts on SELinux hosts (Fedora, RHEL): `./database:/docker-entrypoint-initdb.d:ro,Z`.

### 11.2 Rootless port 443

Rootless Podman cannot bind ports under 1024 by default. Pick one:

1. Publish `8443:443` and open `https://localhost:8443`. Default for development.
2. On a Linux server: `sysctl net.ipv4.ip_unprivileged_port_start=443`.

### 11.3 Commands

```bash
cp .env.example .env
sh scripts/gen-cert.sh
podman compose --profile app up --build -d
podman compose --profile app down
podman compose --profile app down -v   # wipe database volume
```

Windows: install Podman Desktop, run `podman machine init` then `podman machine start`. `podman compose` calls podman-compose.

### 11.4 Server deployment (Linux)

- Generate Quadlet units (`.container`, `.volume`, `.network`) in `deploy/quadlet/`.
- Copy to `~/.config/containers/systemd/`, run `systemctl --user daemon-reload`, then `systemctl --user start bhc-nginx`.
- `loginctl enable-linger <user>` so the stack starts at boot without a login.

### 11.5 Scripts

- `scripts/backup.sh` and `scripts/restore.sh`: replace `docker` with `podman`. Add a `CONTAINER_CLI` variable defaulting to `podman`.
- Same for the `.ps1` scripts.

### 11.6 Production database: Neon Free

Requirement: free, open source PostgreSQL, never paused or deleted when idle.

Choice: Neon Free plan.

- Neon is standard PostgreSQL, and Neon's own code is open source (Apache 2.0). The schema, triggers, roles, and `pg_trgm` run unchanged.
- Idle behavior: the compute stops after 5 minutes with no queries. The data stays in storage. The next request wakes it in a few hundred milliseconds. No manual restore, no deletion for inactivity.
- Free plan limits (November 2026): 1 GB storage per project, 100 compute hours per project per month, no credit card. A barangay master list with change log fits well under 1 GB. Scale-to-zero keeps compute hours low.
- Region: AWS Singapore (`aws-ap-southeast-1`), closest to Naga City. Record the region in `docs/PRIVACY.md`.

Options considered:

| Option | Free | Open source | Idle behavior | Verdict |
| --- | --- | --- | --- | --- |
| Neon Free | Yes | Yes | Compute sleeps, data kept, wakes on request | Use |
| Supabase Free | Yes | Yes | Project paused after 7 days, manual restore from dashboard | Rejected |
| Oracle Cloud Always Free VM with Podman Postgres | Yes | Yes (self-hosted) | Oracle stops idle Always Free VMs | Rejected for production |
| Barangay PC with Podman Postgres | Yes | Yes | Never paused | Fallback, needs the PC on and reachable |

Free plan terms change over time. The plan protects the data three ways: nightly encrypted backups you hold (11.9), plain PostgreSQL with no Neon-only features, and a tested move to self-hosted Podman Postgres (11.10).

### 11.7 Changes to run on Neon

- Neon does not run `docker-entrypoint-initdb.d`. Add `scripts/migrate.js`: applies `database/*.sql` and `database/migrations/*.sql` in order, records each file in a `schema_migrations` table, skips files already applied. Same script runs against Podman Postgres and Neon.
- Roles: create the owner role in the Neon Console. `02_api_role.sql` creates the least-privilege `bhc_api` role the same way it does locally.
- Connection: use the pooled connection string (host with `-pooler`) and `sslmode=require` in `DATABASE_URL`.
- Pooling note: Neon's pooler runs PgBouncer in transaction mode. `set_config('app.current_user_id', ..., true)` is transaction-local, so the audit triggers keep working inside `withTransaction()`. Do not use session-level `SET` or session prepared statements.
- Cold start: set `connectionTimeoutMillis` to 10000 in `api/src/db.js` and retry a failed first connection once. Health check retries too.
- Keep the `pg` driver. No Neon serverless driver, so the API stays portable.

### 11.8 Where each part runs

| Part | Local and test | Production |
| --- | --- | --- |
| Database | Podman `db` container | Neon Free, Singapore |
| API (Express) | Podman `api` container | Vercel Hobby, project `bhc-api`, function region Singapore (`sin1`) |
| Web (PWA) | Podman `nginx` container | Vercel Hobby, project `bhc-web`, static files on Vercel's CDN |

The API holds the only database credentials. The browser never connects to Neon.

### 11.9 Backups of the Neon database

- Neon Free keeps only a short restore window, so own backups are required.
- Nightly job: `pg_dump` from Neon, pipe through `age` with the public key, save as `bhc-YYYY-MM-DD.sql.age`.
- Run it from the Admin's PC (scheduled task) or a server running the API. Keep 14 daily and 12 monthly copies, one copy off that machine.
- The private key stays offline with the Admin. Without it, a stolen backup is unreadable.

### 11.10 Exit plan

- Quarterly restore drill: decrypt the latest backup, restore into the local Podman `db`, run `scripts/migrate.js` (no changes expected), run api-test against it.
- If Neon changes its free plan, point `DATABASE_URL` at the restored Podman Postgres and continue. No code changes.

### 11.11 Production hosting: Vercel Hobby

Requirement: free hosting for the API and the PWA.

Choice: Vercel Hobby plan for both, as two projects from the same repo.

- Free, no credit card. Vercel's Hobby plan is limited to personal, non-commercial use. This system is for personal use, so it fits. If the barangay or city takes it over as an official system, move to Vercel Pro or the self-hosted Podman setup (11.4).
- Express runs with zero configuration. Vercel bundles the whole Express app into one function on Fluid compute. The function wakes on request, with no long cold start like Render's free tier.
- HTTPS comes built in, which the PWA service worker needs.
- Function region Singapore sits next to the Neon database in Singapore. Short trips between API and database.

Options considered:

| Option | API | PWA | Idle behavior | Verdict |
| --- | --- | --- | --- | --- |
| Vercel Hobby | Yes, Express zero-config | Yes | Function starts on request | Use |
| Render Free | Yes | Yes (static sites never sleep) | Web service sleeps after 15 min, about 1 min to wake | Fallback |
| Cloudflare Pages | No Express | Yes | n/a | Not needed |
| Fly.io, Railway | No free plan for new users | | | Rejected |

Hosting platforms are services, not part of the code. The code stays plain Node.js, Express, and static files, so it runs on Podman (11.4) or Render with no changes.

### 11.12 Same-origin setup

Two Vercel projects, one address for the phone:

```
https://bhc-tago.vercel.app/            -> bhc-web (PWA)
https://bhc-tago.vercel.app/api/*       -> rewrite (proxy) to https://bhc-api.vercel.app/api/*
```

- `web/vercel.json`: rewrite `/api/:path*` to the API project, SPA fallback to `index.html`, and headers below.
- Same origin means no CORS setup, and the service worker and the API share one scope.
- Headers in `web/vercel.json`:
  - `sw.js` and `manifest.webmanifest`: `Cache-Control: no-cache` so updates reach phones.
  - Hashed assets in `/assets/`: `Cache-Control: public, max-age=31536000, immutable`.
  - All pages: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, a Content Security Policy allowing only `self`.

### 11.13 Changes to run the API on Vercel

- `api/src/app.js` exports the Express app. `api/src/server.js` keeps `app.listen()` for Podman. Vercel uses the exported app.
- Rate limits: `express-rate-limit` keeps counts in memory, and Vercel runs several copies of the function. Move login and password limits to a PostgreSQL store (`rate_limits` table) so every copy shares the counts.
- Database pool: `max: 3` connections per function instance, Neon pooled URL, `idleTimeoutMillis: 5000`. On Vercel, register the pool with `attachDatabasePool` from `@vercel/functions` so idle connections close before the function sleeps.
- No timers or background jobs in the API. Sync runs on the phone. Backups run from the Admin's PC (11.9).
- No files written to disk. The function filesystem is temporary.
- `express.static` is ignored on Vercel. The API serves JSON only, so nothing changes.
- Secrets live in Vercel project environment variables: `DATABASE_URL`, `JWT_SECRET`, `SESSION_HOURS`, `BHC_ENV=production`. Never in `vercel.json` or the repo.

### 11.14 Limits to watch

- Hobby has monthly usage limits. Past a limit, the feature stops until 30 days pass. A barangay with a few BHWs syncing stays far below them. Check usage on the Vercel dashboard monthly.
- Hobby keeps runtime logs for 1 hour. The audit trail lives in `change_log` in the database, so nothing is lost.
- Deploys: push to `main` deploys production. Every other branch gets a preview URL. Preview deploys use a separate Neon branch database, never production data.

---

## 12. API changes

| Endpoint | Purpose |
| --- | --- |
| `GET /api/lookups` | All code lists in one call, for offline cache |
| `POST /api/devices` | Register device on first login |
| `DELETE /api/devices/:id` (Admin) | Revoke device (sets `revoked_at`, no row delete) |
| `POST /api/sync/push` | Batch of outbox ops |
| `GET /api/sync/pull?since=` | Changes since cursor, BHW puroks only |
| `GET /api/households/:uuid/print` | Print data for Admin (online) |
| `POST /api/rounds`, `PATCH /api/rounds/:id` (Admin) | Open and close visit rounds |
| `GET /api/rounds/:id/progress` | Counts per purok |
| `GET /api/rounds/:id/changes` | Changes summary for the round |

- Every sync route checks role, purok scope, and device status.
- Rate limit `sync/push` per device.
- Update `docs/openapi.yaml` and the Bruno collection.

---

## 13. Real resident data

v1 was built for synthetic data only. v2 holds real names, birth dates, PhilHealth numbers, pregnancy, family planning, disability, and medical history. Under RA 10173 these count as sensitive personal information, even on a system you run yourself. The safeguards below go in before the first real record.

### 13.1 Separate test data from real data

- Move `database/03_demo_seed.sql` to `database/seed/` so it never runs on the production volume.
- Add `BHC_ENV=production|test` to `.env`. The API refuses to start in production if any demo username (`admin1`, `bhw1`, `bhw2`, `midwife1`) exists.
- First run in production: `podman exec -it bhc-api node scripts/create-admin.js` prompts for the Admin username and password. No default password exists anywhere.
- Never copy production data into the test stack. Tests and screenshots use generated data only.
- Remove the "Synthetic data only" banners from the README and UI. Replace them with the privacy notice from 13.5.

### 13.2 Access and accounts

- Passwords: 12 characters minimum, checked against a list of common passwords.
- Lock an account for 15 minutes after 5 failed logins.
- Sessions expire after 8 hours online. Offline PIN rules stay as in 7.9.
- Admin reviews the user list and device list every month. Deactivate accounts of BHWs who leave.
- Admin views of resident records write a `VIEW` entry to `change_log` (extend the action CHECK). Every look at health data leaves a trace.

### 13.3 Data in transit and at rest

- Replace the self-signed cert with a Let's Encrypt cert (certbot, open source) once the server has a domain. A LAN-only setup keeps the self-signed cert, installed as trusted on each BHW phone.
- PostgreSQL volume on an encrypted disk (LUKS on Linux, BitLocker on Windows).
- Phones: Dexie encryption from 7.9. Require a screen lock on every BHW phone.
- Printed forms hold the same data as the app. Store printed forms in a locked cabinet. Shred spoiled prints.

### 13.4 Backups

- `scripts/backup.sh` pipes `pg_dump` through `age` (open source) with a public key. Only the holder of the private key restores.
- Schedule: daily, keep 14 daily and 12 monthly copies.
- Store one copy off the server (external drive kept by the Admin).
- Test a restore every quarter into the test stack on an isolated machine, then wipe it. Log the test in `docs/BACKUP_RECORD.md`.

### 13.5 Privacy notice and consent

- Show the privacy notice on the first screen of the encode wizard. BHW reads it to the household and ticks "Notice given" with the date. Store the tick on the household.
- Use the confidentiality text from the paper form (RA 11315 Section 10 and the Data Privacy Act) as the base of the notice.
- Add a "Request" log for residents asking to see, correct, or remove their data. Removal sets `is_active = false` with reason "Data subject request", per the no-delete rule.

### 13.6 Breach response

- Write `docs/BREACH_RESPONSE.md`: who to call, how to revoke devices, how to rotate `JWT_SECRET` and database passwords.
- A lost phone with unsynced or cached data counts as a possible breach. Revoke the device the same day.
- NPC rules require notice to the Commission and affected residents within 72 hours of knowing about a breach of sensitive personal information. Confirm the exact steps with the barangay or city Data Protection Officer.

### 13.7 Registration with the NPC

- NPC Circular 2022-04 requires registration of the Data Protection Officer and the data processing system when a controller processes sensitive personal information of 1,000 or more individuals.
- A barangay master list passes 1,000 residents fast. The barangay, as controller, handles registration. Bring this plan to the barangay or city DPO before go-live.

### 13.8 Retention

- Agree a retention period with the barangay and the RHU (for example, keep records of residents who moved away for 5 years, then anonymize).
- Add a yearly Admin task to list records past retention. Anonymize names, birth dates, and PhilHealth IDs on those rows. Counts for reports stay.

---

## 14. Build with Claude Code

The work is split into task cards. Each card fits one Claude Code session: a small set of files, clear steps, and a command proving it works. Cards marked HUMAN need you (a ruler, a real phone, a printer, a meeting, a design decision). Claude Code stops and waits at those.

### 14.1 Setup before the first session

1. Commit `CLAUDE.md` (in the repo root, written with this plan). Claude Code reads it at the start of every session.
2. Install on the machine running Claude Code: Node.js 20+, Podman, Git. Check with `node -v && podman -v && git -v`.
3. Start the database once: `podman compose -f compose.yaml -f compose.test.yaml up -d db`. The test override publishes Postgres on `127.0.0.1:5432` only, so API tests on your machine reach it. Production compose keeps the database unpublished.
4. Work on branch `v2-pwa`. One branch per card: `v2/T05-roles-api`. Merge after the card's check passes.

### 14.2 How to run a card

Prompt pattern:

```
Do task T05 from BUILD_PLAN.md. Read the sections it lists first.
Stop after the Check passes and show me the diff summary.
```

Rules for every card (also in CLAUDE.md):

- Read the listed plan sections and the files in "Touches" before editing.
- Write or update tests in the same card.
- Run the Check command. Do not mark the card done if it fails.
- Tick the card's box in this file when done.
- Never use real resident data. Tests use generated data.
- Ask before adding any dependency not in section 3.

### 14.3 Checks used by many cards

| Name | Command |
| --- | --- |
| api-test | `cd api && npm test` |
| shared-test | `cd packages/shared && npm test` |
| web-build | `cd web && npm run lint && npm run lint:no-emoji && npm run build` |
| web-unit | `cd web && npm test` |
| e2e | `cd web && npx playwright test` |
| stack | `podman compose --profile app up --build -d && curl -fsk https://localhost:8443/api/health` |

### 14.4 Task cards

#### Stage A. Foundation

- [ ] **T00 HUMAN. Confirm open items.** Answer section 17 items 1 to 5. Measure table width and row height on the paper form. Edit section 9 numbers if they differ.
- [x] **T01. Podman files.** Read 11. Touches: `compose.yaml`, `compose.test.yaml`, `api/Containerfile`, `nginx/Containerfile`, `.containerignore`, README quick start. Check: stack.
- [x] **T02. Podman scripts.** Read 11.5, 13.4. Touches: `scripts/backup.*`, `scripts/restore.*`. Check: run backup then restore against the test stack, row counts match.
- [x] **T03. Shared package.** Read 7.8, 10, 9.4 mapping notes. Create `packages/shared` with code lists (`label`, `paper_label`, `print_code`), Zod schemas, `ageRiskGroup()`, masterlist rules. Wire API and web to import it. Check: shared-test (includes the 1,000 birth date comparison against SQL), api-test.
- [x] **T04. Two roles, database.** Read 4.3. Touches: `database/migrations/001_two_roles.sql`, seed. Check: api-test.
- [x] **T05. Two roles, API and tests.** Read 4. Touches: `api/src/middleware/*`, routes, Bruno tests. Check: api-test.

#### Stage B. UI/UX redesign

- [x] **T06. Test tooling, tokens, fonts, shadcn theme.** Read 5.2, 5.9, 5.11. Map tokens to shadcn variables. Add `lint:no-emoji` script and an ESLint `no-restricted-imports` rule for `lucide-react` outside `icons.js`. Add Vitest (`npm test` in web) and Playwright with a 360 x 800 project and a 1280 x 800 project. Touches: `web/src/styles/tokens.css` (replaces color parts of `base.css`), `@fontsource/atkinson-hyperlegible-next`. Check: web-build.
- [x] **T07. shadcn components, icon map, design page.** Read 5. Add the shadcn components in 5.9 with the CLI. Write `web/src/lib/icons.js` from 5.10. Delete the replaced v1 components once nothing imports them. Build `/design` route with tokens, chip grid, cards, sync chips, and the 4 phone screens with sample data. Playwright saves 360 x 800 screenshots to `docs/design/`. Check: e2e (design spec).
- [x] **T08 HUMAN. Approve design.** Review `docs/design/*.png`. Approve or list changes. Claude Code repeats T06 to T07 until approved.
- [x] **T09. App shell.** Read 5.3. Touches: `Layout.jsx`, new `BottomNav.jsx`, `SyncBadge.jsx`, Admin sidebar. Check: web-build, e2e (nav spec at 360 px and 1280 px).
- [x] **T10. Code chip input.** Read 5.4, 5.9. New `ChipGroup.jsx` built on shadcn `toggle-group`, with filter box (`input`) and keyboard support. Replace selects in forms. Check: web-unit, e2e (keyboard spec).
- [x] **T11. Encode wizard.** Read 5.5. Rebuild `HouseholdFormPage.jsx` as 4 steps with sticky action bar. Still online-only at this stage. Check: e2e (encode spec).
- [x] **T12. Households and residents screens.** Read 5.5. Touches: `ResidentsPage.jsx`, new `HouseholdsPage.jsx`. Check: e2e.
- [x] **T13. Lists and admin screens.** Touches: `MasterlistsPage.jsx`, `UsersPage.jsx`. Check: e2e.

#### Stage C. PWA and offline

- [x] **T14. PWA shell.** Read 6. Add `vite-plugin-pwa`, manifest, icons generated from `naga-logo.svg` with `sharp`. Check: web-build lists `sw.js`; e2e loads app, goes offline, reloads, app shell renders.
- [x] **T15. Sync schema.** Read 7.2. Migration `002_sync.sql`: `uuid`, `row_version`, `sync_ops`, `devices`. Check: api-test.
- [x] **T16. Lookups and devices API.** Read 12. Check: api-test.
- [x] **T17. Sync push API.** Read 7.4, 7.7. Tests: applied, replayed op, field merge, same-field conflict, exact duplicate, wrong purok. Check: api-test.
- [x] **T18. Sync pull API.** Read 7.5. Tests: cursor paging, purok scope, deactivations included. Check: api-test.
- [x] **T19. Local database.** Read 7.1, 7.9. Dexie schema, AES-GCM field encryption with PBKDF2 key from PIN. Unit tests with `fake-indexeddb`. Check: web-unit.
- [x] **T20. Outbox and sync worker.** Read 7.4, 7.6. Check: web-unit with a mocked API, e2e (offline encode then sync).
- [x] **T21. Screens read and write locally.** Point wizard, lists, and masterlists at Dexie. Check: e2e.
- [x] **T22. Needs attention screen.** Read 7.7. Check: e2e (conflict spec).
- [x] **T23. PIN, expiry, wipe, revoke.** Read 7.9. Check: web-unit, e2e (5 wrong PINs wipe, revoked device wipes).

#### Stage D. Visit rounds

- [x] **T24. Rounds schema and API.** Read 8.1 to 8.3, 8.7. Migration `003_rounds.sql`, data migration to "Initial profiling". Check: api-test.
- [x] **T25. Rounds offline.** Read 8.6. Dexie tables, outbox groups, server group transaction. Check: api-test, web-unit.
- [x] **T26. Revisit flow.** Read 8.4, 5.5. Check: e2e (revisit spec).
- [x] **T27. Revisit prompts.** Read 8.5. Check: shared-test (each prompt rule), e2e.
- [x] **T28. Progress, changes summary, round filter.** Read 8.7, 8.8. Check: api-test, e2e.

#### Stage E. Printing

- [x] **T29. Blank form.** Read 9. Route `/print/household/blank`. Playwright `page.pdf()` at 330.2 x 215.9 mm into `docs/forms/blank-output.pdf`, then a PNG of page 1. Claude Code compares the PNG to the scan by eye and lists differences. Check: e2e (print spec).
- [x] **T30. Filled and visit print.** Read 9, 8.9. Routes for household, visit snapshot, batch per purok. Test with 15 members for page 2. Check: e2e.
- [ ] **T31 HUMAN. Printer check.** Print the blank PDF on 8.5 x 13 paper at 100 percent. Overlay on the paper form. Report column lines off by more than 1 mm. Claude Code adjusts widths in a follow-up.

#### Stage F. Real data readiness

- [x] **T32. Seed separation and first Admin.** Read 13.1. Check: api-test (production guard test), stack with `BHC_ENV=production` refuses demo accounts.
- [x] **T33. Password rules, lockout, VIEW log.** Read 13.2. Check: api-test.
- [x] **T34. Encrypted backups.** Read 13.4. `age` in backup script. Check: backup, restore with key, row counts match.
- [x] **T35. Privacy notice and requests.** Read 13.5, 13.6. Touches: wizard step, request log, `docs/BREACH_RESPONSE.md`. Check: e2e.

#### Stage G. Production database and hosting

- [x] **T36. Migration runner.** Read 11.7. `scripts/migrate.js` with `schema_migrations`. Replace initdb mounts in `compose.yaml` with a migrate step. Check: wipe local volume, run migrate twice (second run applies nothing), api-test.
- [x] **T37. Neon-ready API.** Read 11.7. Pooled URL, SSL, 10 s timeout, one retry, no session-level settings. Test: stop and start the local db mid-run, API recovers. Check: api-test.
- [x] **T38 HUMAN. Create the Neon project.** Neon Free, Singapore region, owner role. Put the pooled `DATABASE_URL` in the production `.env`. Never paste it into chat or commit it.
- [x] **T39. Run migrations on Neon.** Claude Code runs `scripts/migrate.js` with the production URL from `.env`, then a read-only smoke query. Check: `schema_migrations` lists every file, `bhc_api` login works.
- [x] **T40. Nightly encrypted backup.** Read 11.9. Script plus scheduled task setup (Windows Task Scheduler and systemd timer files). Check: one manual run makes a `.sql.age` file, decrypts with the test key, restores into local Podman.
- [x] **T41. Restore drill script.** Read 11.10. `scripts/restore-drill.sh` automates decrypt, restore, migrate, api-test. Check: script exits 0.

- [x] **T42. Vercel-ready API.** Read 11.13. Export app, PostgreSQL rate-limit store, pool settings with `attachDatabasePool`. Check: api-test (rate limit shared across two app instances in one test), stack still works.
- [x] **T43. Web hosting config.** Read 11.12. `web/vercel.json` with rewrite, SPA fallback, headers. Check: web-build, e2e against `vercel dev` or a local proxy that mirrors the rewrite.
- [x] **T44 HUMAN. Create Vercel projects.** Sign up for Vercel Hobby with GitHub. Import the repo twice: `bhc-api` (root `api`, region `sin1`) and `bhc-web` (root `web`). Set environment variables from 11.13. Never paste secrets into chat.
- [ ] **T45. Deploy and smoke test.** Push to a preview branch. Run the e2e smoke spec against the preview URL with a Neon preview branch: login, encode offline, sync, print. Check: smoke spec green on the preview URL.

#### Stage H. Finish

- [x] **T45a. Help page.** Read 5.13, 5.7, 5.8. Touches: `packages/shared/src/help.js`, new `web/src/pages/HelpPage.jsx`, Me row, route, icon row. Check: shared-test (every topic has 3 to 6 steps, both roles covered), web-build, e2e (help spec: opens at 360 px and shows the role's topics).
- [x] **T45b. First-run tour.** Read 5.13, 4. Needs T45a. Touches: next free migration for `users.tour_seen_at`, `PATCH /api/me/tour`, new `web/src/components/Tour.jsx`, `data-tour` attributes in nav and shell, "Replay tour" row on Me. Check: api-test (flag set once, a user can only set their own), web-unit (step order, skip, focus return), e2e (tour spec: shows on first sign-in only, replay works, BHW and ADMIN get different steps, runs offline).
- [ ] **T46. Acceptance suite.** Read 15. Playwright specs for both scripts in section 15. Check: e2e all green.
- [ ] **T47. Docs.** Update README, DATA_DICTIONARY, PRIVACY, openapi, Bruno. Check: api-test (Bruno collection test).
- [ ] **T48 HUMAN. Field test.** Install on 2 real Android phones and 1 iPhone if available. Run section 15 by hand in airplane mode. One BHW does a 10-household test round and gives feedback.
- [ ] **T49 HUMAN. Go-live.** DPO meeting (13.7), retention agreed (13.8), production install, first Admin created, first encrypted backup tested.

### 14.5 What Claude Code cannot do here

- Hold a ruler to the paper form, print on paper, or test on a physical phone in the sun. These are T00, T08, T31, T48.
- Create cloud accounts or handle production secrets. Those are T38 and T44.
- Talk to the DPO, RHU, or BHWs. T49 and open items.
- Run Podman if the session runs in a cloud sandbox without it. Then run the database with a local PostgreSQL 16 install and use `DATABASE_URL` in `api/.env`, and run the stack check on your own machine.

---

## 15. Offline acceptance test

Run with Playwright (`context.setOffline(true)`) and by hand on a real Android phone.

1. Log in online as `bhw1`. Set PIN. Full pull completes.
2. Turn on airplane mode.
3. Encode 3 households with 4 members each. Close the app between households.
4. Reopen, unlock with PIN. All 3 households are there, marked `Saved on phone`.
5. Print one household. Shows `PENDING-xxxxxxxx` and "Not yet synced".
6. On a second device, `bhw1` edits a resident's occupation online.
7. On the phone, edit the same resident's occupation offline.
8. Turn off airplane mode. Sync runs within 10 seconds.
9. 3 households get real household numbers. The occupation edit shows as a conflict.
10. Resolve the conflict. Outbox is empty. `change_log` shows every change under `bhw1`.
11. Replay the same push request. Server returns `duplicate_op` for every op. No new rows.

Round test:

12. Admin opens round "Test Q1" for Purok 1.
13. `bhw1` goes offline. Visits 3 households: one with no changes, one with a newborn and a member who moved out, one Not home.
14. A pregnant member with LMP over 42 weeks ago triggers the outcome prompt.
15. Sync. Progress shows 2 visited, 1 not home. Changes summary shows 1 new member, 1 moved out, 1 pregnancy closed.
16. Print the first household's visit. Then edit a member in a later round and reprint the old visit. The old print stays unchanged.

---

## 16. Risks

| Risk | Control |
| --- | --- |
| Phone lost with resident data | PIN encryption, 5-try wipe, Admin revoke |
| iOS clears site storage after weeks of no use | Installed PWA, sync on every open, warn on unsynced data older than 3 days |
| BHW forgets to sync | Badge count, warning at 24 hours unsynced |
| Two BHWs share a purok and edit the same resident | Row versions, field merge, conflict screen |
| Print layout drifts between browsers | Measured mm widths, fixed table layout, test in 3 browsers |
| Round falls behind, households missed | Progress dashboard, Not home list, batch paper forms |
| Two BHWs visit the same house in one round | Unique visit per household per round, conflict screen |
| Admin sees health data | Read-only, every view logged, documented in PRIVACY.md |
| Real data leaks into test stack or screenshots | Production guard, generated test data only, no copies of production |
| Server disk stolen | Encrypted disk, encrypted backups |
| Neon changes or ends its free plan | Plain PostgreSQL, nightly encrypted backups, quarterly restore drill into Podman (11.10) |
| Vercel Hobby limit reached or terms change | Usage check monthly, plain Express code, Render or Podman fallback (11.11) |
| Barangay adopts the system officially | Hobby is personal use only. Move to Vercel Pro or self-hosted Podman. |
| Slow first request after idle | Pooled connection, 10 s timeout, one retry. Phones sync in the background, so BHWs rarely wait. |

---

## 17. Open items

1. Meaning of PhilHealth category "U" (cut off on the scan).
2. Separate "Catholic" entry in the religion legend: keep or treat as a print error.
3. Instructions link URL printed on the form (unreadable on the scan).
4. Admin read access to health data (confirm).
5. Household number across rounds: confirm with the RHU the number stays the same every round.
6. Retention period, agreed with the barangay and RHU.
7. Custom domain (optional). The free `vercel.app` address works for the PWA.
