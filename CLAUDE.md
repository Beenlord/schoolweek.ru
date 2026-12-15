# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Always use Context7 when I need library/API documentation, code generation, setup or configuration steps without me having to explicitly ask.

## Workflow rule — no command execution

Only write/edit code and files. Do not run shell commands of any kind in this repository — no `composer`, `npm`,
`npx`, `vite`, `artisan`, `docker`, `git commit`/`push`, test runners, etc. — even to verify a change (build, lint,
test, migrate). This explicitly includes frontend commands: `npm run dev`, `npm run build`, `npm install`/`npm ci`,
running `vite` directly, or any other Node/npm-based tooling in this repo. The user runs every command themselves.
If a change needs verification (e.g. "does this build"), say so and let the user run it, rather than running it.
This applies to every request in this repo, not just the one that set it.

## Project

schoolweek.ru ("Lemonade") — a digital "school diary": a nostalgia-driven weekly planner/schedule, styled after the
paper school diary, built around a "week on one page" concept. See `README.md` (Russian) for the product pitch.

## Stack

- **Backend**: Laravel 13 (PHP 8.4), installed and runnable (`vendor/`, `artisan`, `app/` all present).
- **Auth**: session-based, on the stock `web` guard — `laravel/sanctum` ^4.0 is present only so `auth:sanctum` on
  `routes/api.php` accepts the app's own session (`EnsureFrontendRequestsAreStateful`); no bearer tokens are
  issued anywhere. `config/auth.php` **is published** (it was not, before per-device remember tokens) and points
  the `users` provider at the custom driver `eloquent-devices`.
  **Remember-me is per device**: `users.remember_token` is gone; each login inserts a row into `remember_tokens`
  (sha256 of the token, `user_agent`, sliding `expires_at`). `App\Auth\DeviceRememberUserProvider` overrides only
  `retrieveByToken`/`updateRememberToken` on `EloquentUserProvider` — the recaller cookie itself stays pure
  Laravel. `App\Models\User` keeps the token in a plain in-memory property (`getRememberToken`/`setRememberToken`
  overridden, `getRememberTokenName()` returns `null`) so Eloquent never tries to persist a column that no longer
  exists; a side effect that the design relies on is that a session-loaded user has an empty token, which makes
  `SessionGuard::logout()` skip `cycleRememberToken()` and stops stray rows appearing. Revocation is explicit, via
  `App\Auth\DeviceTokens`: logout drops **this** device, a profile password change drops **other** devices, and a
  secret-question password reset drops **all** of them.
- **API docs**: `dedoc/scramble` ^0.13 generates an OpenAPI document from route/validation introspection, served at
  `/docs/api` (config: `config/scramble.php`, access restricted by `RestrictedDocsAccess` middleware).
- **Frontend** — Vue 3 and Vue Router. `resources/js/router.js` owns screen routing and
  access redirects. Vite builds the root `index.html` into `public/build/`. JSON requests share
  the client in `resources/js/api.js`. The `@` and `@css` aliases are mirrored in `jsconfig.json`.
- **Day editor**: Tiptap 3 (`@tiptap/vue-3`, `@tiptap/starter-kit`, `@tiptap/extension-list`, `@tiptap/pm`) inside
  a modal (`Components/DayModal.vue` → `Components/DayEditor.vue`), replacing the old inline `<textarea>`.
  `days.content` **stays markdown**; conversion both ways lives in `resources/js/markdown.js`, hand-written
  rather than via `tiptap-markdown`, and round-trip stability is the contract — `serializeDoc` escapes anything
  that would re-parse as markup. Nested lists are supported because Tab creates them and silently dropping them
  on save would destroy user content. **StarterKit deliberately disables headings/blockquote/code/strike/link/
  hardBreak**: the serializer has no representation for them, so allowing their creation would lose formatting
  at save time — if you add a node type to the editor, add it to `markdown.js` in the same change.
  `Components/RichText.vue` renders the same content read-only for week-grid previews via `h()`, never `v-html`,
  which is why there is no HTML sanitizer anywhere — there is no injection path to sanitize.
  The toolbar is a plain footer inside the modal. It ends up above the on-screen keyboard without any
  positioning of its own: `composables/useKeyboardInset.js` reports the keyboard height and the visual
  viewport's `offsetTop`, the modal shrinks to the visible area via padding, and its bottom edge therefore
  *is* the top of the keyboard. Don't reintroduce `position: fixed` on the toolbar — that was the earlier
  design and it needed a breakpoint plus per-frame offsets to do the same job. Editor state still flows through the
  existing `saveSoon`/`saveDay`/IndexedDB path unchanged — content is a plain string to everything downstream.
- **Search** (`Components/DaySearch.vue` + `searchDays` in `offline/db.js`) runs **entirely against IndexedDB**,
  online included — there is no server endpoint and none is needed, because the first `sync` (no cursor) returns
  *every* day the user has, so the local copy is the full corpus, not just visited weeks. Offline support falls
  out of that for free. Search remains an overlay in `/now`, triggered from its `#bottom-bar` slot. Two implementation constraints worth keeping:
  the scan walks a cursor newest-first and stops at the limit, and matching uses a pre-compiled `RegExp` rather
  than `content.toLowerCase().includes()` — the latter allocates a copy of every day's text on every keystroke.
  Storage is *not* a concern people should "fix": the corpus predates search and is a few MB per decade.
- **Events** (`events` table, `App\Models\Event`, `Api\EventController`) — see README, «События», for the spec.
  Recurrence is an *optional property*, not the concept: `frequency` is `once|daily|weekly|monthly|yearly` and
  `once` is the default. The server stores **rules only**; expanding a rule into actual dates happens **only on
  the client** (`resources/js/events.js`). There is deliberately no "events for week X" endpoint — a PHP copy of
  that calendar would be a second `WeekCalculator`-style duplicate to keep in sync.
  - `repeat_on` is one nullable JSON column holding weekdays `1–7` for `weekly` or days-of-month `1–31` for
    `monthly`, and `null` otherwise. One column rather than two because only one is ever in use and the
    frequency makes the meaning unambiguous. `EventController::normalized()` **nulls out fields that don't
    apply** to the chosen frequency instead of storing them "just in case".
  - Day-of-month values **clamp to the last day of short months** rather than skipping (owner's decision), and
    the same rule covers 29 February for `yearly`. Useful consequence: picking the 31st gives "last day of the
    month" for every month.
  - Rows are **soft-deleted** and `sync` returns deleted ones with `deleted: true` — unlike days, events get
    removed, and a hard delete would leave them alive forever on every other device.
  - Colours are palette keys (`Event::COLORS` ↔ `EVENT_COLORS` in `events.js` ↔ `--color-event-*` tokens); the
    Tailwind classes are spelled out in a literal map in `events.js` because `bg-event-${color}` would never be
    found by the scanner.
  - **No list screen, by design**: the panel button creates, and editing is reached by clicking the event's
    strip in the calendar. Creating/editing needs the network; viewing works offline from IndexedDB store
    `events`. Strips are pinned below the day cell's scroll area (capped at 2 + "ещё N", because they take
    that space permanently) and sit above the text *inside* the scroll in the day editor.
  - `remind` / `remind_minutes_before` columns exist, but **delivery is not built yet** — see README for the
    push design (client uploads computed occurrence timestamps so the server still never learns the rules).
  - The feature carries a **`beta` badge** in `EventModal`'s header, precisely because that toggle saves but
    does nothing yet. Drop the badge when push delivery ships, not before.
- **Date/util libs**: `dayjs` and `lodash` (both `dependencies`). **Never `import dayjs from 'dayjs'` directly** —
  import it from `resources/js/dayjs.js`, which is the one place plugins are registered (`utc` → `timezone` →
  `isoWeek`, in that order; `timezone` is built on `utc`). `extend()` mutates the dayjs module globally, so
  scattering `extend` calls makes `.tz()`/`.isoWeekday()` depend on module load order, which the bundler decides.
  That module also exports `guessTimezone()` (`dayjs.tz.guess()`), used by `Register.vue` to prefill the profile
  and by `Now.vue` as a fallback. lodash is imported per method (`import keyBy from 'lodash/keyBy'`), never as a
  whole — the package is CJS and a namespace import would drag the entire library into an offline-first bundle.
- **Styling**: Tailwind CSS 4 (`tailwindcss` + `@tailwindcss/vite` in `devDependencies`) via CSS-first config —
  `resources/css/app.css` (plain CSS, not `.scss`: Tailwind v4 explicitly recommends against pairing itself with a
  Sass/Less/Stylus preprocessor — its `@theme`/`@apply` at-rules aren't guaranteed to survive being piped through
  `sass` first — and nothing here actually needed Sass-specific syntax), imported from `resources/js/app.js`, holds
  the "тетрадный" design tokens (`@theme`: paper/ink/accent colors, `Caveat`/`Nunito` fonts) plus `.ruled-paper`/
  `.ruled-margin` helper classes used by the day-grid on `/now`. `sass` is still a listed devDependency but nothing
  in the tree uses it anymore — keep it only if you're intentionally planning non-Tailwind-entry `.scss` files.
- **PWA** — Caddy serves the static shell and the root `/sw.js`. Workbox precaches the shell
  and bundled resources, including fonts. API and documentation URLs bypass navigation fallback.
  The manifest starts at `/now` with scope `/`. Check PWA behavior with the production build.
  The update dialog waits for open editors to close. A prepared worker can activate after all
  windows close. Normal startups use the cached shell immediately and check for releases in the background.
- **Offline storage** — `offline/db.js` keeps the original `lemonade` database. After a confirmed
  login it copies legacy data into `lemonade-accounts`, keyed by `users.id`. Logout leaves the data
  and pending writes on disk. Both migration lists are append-only in `offline/migrations.js`.
  The migration claims the legacy data once, in the same transaction as the copy.
  The cached-week marker determines whether a week can be edited offline. A genuinely divergent
  edit leaves the server text active and stores the local text for recovery.
- **The owner tests on iOS as an installed PWA** (added to the Home Screen), not as a page in Safari. Assume
  that environment when reasoning about a bug report or proposing a fix, and say which environment you mean if
  it matters. Consequences worth holding onto:
  - **Web Push is actually available there** (iOS 16.4+ requires exactly this — an installed PWA; in
    Safari-as-browser it does not work at all), so notification work is testable on the owner's device.
  - **There is no browser chrome**: no address bar, no visible Back button. Week navigation via
    `history.pushState`/`popstate` is reachable only through the app's own controls and the iOS edge-swipe
    gesture — and that gesture competes with the week swipe, which the grid's `touch-action: pan-y pinch-zoom`
    deliberately constrains.
  - A symptom seen in one environment does not automatically reproduce in the other; `display: standalone`
    changes viewport behaviour and browser UI, so reproduce in the installed app before concluding a fix worked.
- **iOS/iPadOS touch constraints — don't "tidy" these away.** Five rules exist because Safari both rubber-bands
  the document on any touch and zooms on double-tap, either of which fights the week swipe:
  `body { touch-action: manipulation }` in `app.css` (kills double-tap zoom while keeping panning and pinch-zoom —
  **not** `user-scalable=no`/`maximum-scale=1` in the viewport meta, which iOS Safari has deliberately ignored
  since iOS 10 and which would kill pinch-zoom where it is honoured), `html { overscroll-behavior: none }` in
  `app.css` (kills the bounce and pull-to-refresh; it does **not** disable scrolling, so `/me` and the auth pages
  still scroll), `overscroll-contain` on every scrollable box (`main` when not `fit`, each day cell, each
  `textarea`) so reaching their end doesn't chain to the page, `[touch-action:pan-y_pinch-zoom]` on the week grid
  — the swipe handlers are `.passive` and *cannot* `preventDefault()`, so horizontal panning has to be refused
  declaratively, and the explicit `pinch-zoom` keeps zoom working (plain `touch-pan-y` would forbid it) — and
  `min-h-dvh` rather than `min-h-screen` in `AuthLayout`, since `100vh` on iOS excludes the address bar and makes
  a page that fits scroll anyway. What this does **not** address: tapping a day cell opens the keyboard and Safari
  scrolls the visual viewport to reveal the caret; that needs a different fix if it ever becomes a problem.
- **Client-side week switching** — `Pages/Now.vue` uses the Vue Router date query and builds
  the week from the profile timezone. Keep `resources/js/week.js` and `App\Support\WeekCalculator`
  in sync. The page reads the account cache first and then fetches `/api/weeks/{date}`. The editor
  persists each edit to IndexedDB and debounces network sync. The sync module pushes dirty rows
  before pulling days and events, using cursors scoped to the same account.
- **Database**: MariaDB (`config/database.php` default connection is `mariadb`, not Laravel's stock `sqlite`).
- **Cache/Queue/Sessions**: Redis for cache and queue (`config/cache.php`, `config/queue.php` both default to
  `redis`); sessions default to Laravel's stock `database` driver (`config/session.php`) — this currently requires
  the `sessions` table, which does have a migration (`database/migrations/..._create_sessions_table.php`).

## Product spec (MVP)

`README.md` (Russian) now contains the actual product spec, agreed with the project owner — read it before
implementing schedule/day or auth features. Highlights, so context isn't lost if `README.md` drifts:

- **Day** is the core content unit: `(userId, date)` → one freeform markdown text field, rendered live (WYSIWYG,
  no raw markdown syntax shown to the user), not split into sub-rows. Week = Monday-anchored, not stored as its own
  entity, just computed.
- **Week grid** mirrors the paper diary spread: Mon/Tue/Wed in one column, Thu/Fri/Sat/Sun in the other, with Sat and
  Sun as two independent half-height cells (not a merged cell). Day-cell previews **wrap** long lines exactly the
  way the editor does (`whitespace-pre-wrap` + `wrap-break-word`), so nothing spills past the cell edge. The spec
  originally called for truncation instead; users asked for wrapping, since a truncated tail was invisible with no
  hint that it existed. Wrapping is safe for the ruled background because the wrapped lines keep the same
  `line-height`, which must stay equal to `--line-h` on `.ruled-paper`. Empty lines are rendered as a non-breaking
  space — a plain one would collapse and the line would lose its height.
- **Week navigation**: swipe forward/back one week; `Components/WeekPickerButton.vue` (in the header and again in
  the navbar) opens the **native date picker**, and the chosen day switches to the week containing it. That
  component's shape is dictated by two browsers pulling opposite ways, so don't "simplify" it: the real
  `<input type="date">` sits as a transparent overlay and takes the tap itself, because Safari on iOS/iPadOS only
  opens its wheel when the user actually hits the date field — a hidden input plus `showPicker()` silently does
  nothing there (that was the first version, and it failed on iPad). Desktop Chrome is the reverse: clicking the
  field alone won't open the calendar, so the input's own click handler also calls `showPicker()`. Each button
  needs its **own** input, since the picker anchors to its field. The spec
  originally called for a custom `[date–date]` week-cell calendar here; the native one was preferred because it
  is familiar on phones, scrolls years, and needs no markup of its own. Week number is counted from the start of the month
  (not ISO), and a week split across two months belongs to whichever month has the majority of its days.
- **Users**: `name` + `email` (login) + `password` + `timezone` (client auto-detected at registration, user-editable)
  + a secret question/answer pair for password recovery. No email verification, no password-reset email flow — MVP
  recovery is entirely secret-question-based. No surname, no sharing/collaboration between users (out of scope).
- **Responsive**: must be comfortable on desktop/tablet/phone, not just non-broken. Week-swipe gets a button
  fallback (prev/next), hidden below a 768px viewport-width breakpoint (phone — swipe is the only nav there),
  shown at ≥768px (tablet/desktop) — breakpoint is by width, not `pointer: coarse/fine`, since tablets are touch too.
- **Offline / PWA** — the installed app opens from the precached shell. Downloaded diary weeks
  can be edited offline and pending edits sync after reconnect. Search uses the local diary.
- **Out of scope for MVP** — multi-user sharing, notification delivery, full day history, and
  Markdown beyond the formats supported by the editor.

## Current state / gaps to be aware of

- **Routes** — Vue Router owns pages and redirects. Laravel exposes JSON endpoints in
  `routes/api.php`, including session, profile, days, and events. The SPA initializes
  Sanctum CSRF via `/api/sanctum/csrf-cookie`. Scramble remains under `/docs`.
- **No test tooling**: `composer.json` has no `require-dev` section — no PHPUnit/Pest, no `tests/` directory, no
  `phpunit.xml`. There is currently no test or lint command to run.
- **Migrations**: `personal_access_tokens` (Sanctum), `sessions`, `users`, `days`, `add_remember_token_to_users`
  and `move_remember_tokens_to_own_table` (which creates `remember_tokens` and drops the column the previous one
  added). No seeders or factories. Note the pattern: schema changes go in new migrations rather than edits to
  `create_users_table`, because the database already exists and an edited migration would never re-run.
- **`app/helpers.php`** defines a custom `routes_path()` helper (autoloaded via `composer.json`'s `autoload.files`)
  used by `bootstrap/app.php`'s `withRouting()` call — this is non-standard Laravel and worth knowing before
  assuming route file locations follow the framework default.
- **Login is always "remember me"** — `Auth::attempt($credentials, true)` in `AuthenticatedSessionController`,
  with no checkbox in the UI (deliberate: personal diary, installed as a PWA, should open already signed in).
  Sessions are per device, so logging out on the phone leaves the desktop signed in — see the Auth bullet above
  for how. `remember_tokens` rows are pruned for that user on each login; a re-login on a device that still holds
  a valid cookie leaves one unreachable row behind until it expires, which is harmless and not worth code.
  The table carries `user_agent`/`last_used_at` specifically so a "my devices / sign out everywhere" screen can
  be built later — nothing renders them yet.
- **Vue pages** use Tailwind with the notebook tokens in `app.css`. The day editor is the Tiptap
  modal. See `CHECKLIST.md` for auth, account isolation, and PWA upgrade checks.

## Config file convention (established, keep following it)

All `config/*.php` files in this repo have been normalized to Laravel's standard comment-block style, with one
project-specific twist: **section header lines stay in English** (e.g. `| Default Database Connection Name`), but
the **body/description text is translated into Russian**. When editing or adding config files, match this pattern
rather than the framework's stock all-English comments or a fully-Russian header.

## Docker / running the app

The Dockerfile builds its PHP stages from `php:8.4-fpm-alpine` with the project extensions.
The production Compose file starts PHP-FPM, MariaDB, Redis, and the `limonade-app` Caddy container.
Caddy serves the Vue build and forwards API and docs requests to PHP-FPM. The external Caddy
handles the public domain and TLS and forwards traffic to port 8000.

For development, Compose starts the HTTP API on port 8000. `npm run dev` starts Vite for Vue
with a same-origin proxy to the API. The entrypoint still runs migrations, queue, and scheduler.

## Prior architecture (Node/Koa, for product-parity reference only)

The backend was previously a Node.js/TypeScript (Koa + Mongoose/MongoDB) API; that source tree has been deleted, but
its shape is useful context when deciding what the Laravel equivalents should look like:

- Resources: auth (bearer-token sessions, not JWT), users, schedule (day-keyed by `(userId, date)` with soft-delete
  for offline PWA sync via `/schedule/sync?since=` and a `/schedule/batch` bulk endpoint), health, and an OpenAPI
  document generated from the same validation schemas (now the role `dedoc/scramble` fills).

Confirm actual endpoint/data-model parity requirements with the project owner before porting logic — don't assume
1:1 translation from the old API is wanted. One confirmed exception: the project owner explicitly asked for the
offline-sync pattern (`/schedule/sync?since=` + `/schedule/batch`, soft-delete) back — see "Product spec (MVP)"
above, "Offline / PWA" — so that piece can be ported/adapted rather than re-derived from scratch. Note the old API's
`content` field wasn't user-facing markdown rendered live the same way — check current requirements before assuming
other fields transfer as-is.
