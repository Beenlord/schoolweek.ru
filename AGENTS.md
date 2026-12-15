# Repository Guidelines

## Agent Workflow

Edit files directly. The maintainer runs all shell commands, including Git, package installs, builds, linting, tests, and migrations. Report any verification the maintainer needs to run. Use Context7 for library and API documentation, code generation, setup, and configuration guidance.

## Project Structure

Lemonade is a paper-diary-style weekly planner built with Laravel 13, PHP 8.4, Vue 3, and Vue Router. Read [README.md](README.md) for product requirements.

- Vue routes live in `resources/js/router.js`. Laravel routes live in `routes/api.php` and Scramble serves restricted API docs at `/docs/api`.
- Find pages and shared UI in `resources/js/{Pages,Components,Layouts}/`. Offline storage lives in `resources/js/offline/`, Tailwind tokens in `resources/css/app.css`, and the production HTTP entry in `Caddyfile`.

## Local Development and Builds

Use `.env.example` for local configuration and keep credentials out of Git. The maintainer runs these commands from the repository root.

- `docker compose up --build` starts the development API on port 8000.
- `npm ci` installs dependencies and `npm run dev` starts Vue on port 5173 with an API proxy.
- `npm run build` emits `public/build/index.html` and PWA assets.
- `docker compose -f compose.prod.yml up --build` starts `limonade-app` and PHP-FPM.

## Coding Style and Naming

Follow `.editorconfig` for UTF-8, LF, and four-space indentation, with two spaces for JSON and YAML. Use PascalCase for PHP classes and Vue components and the `use` prefix for composables. In `config/*.php`, keep comment headings in English and descriptions in Russian. Import dayjs through `resources/js/dayjs.js` and import lodash by method.

## Architecture and Data

- **Authentication.** Sanctum accepts Laravel's session for the first-party API. Login always remembers the device. Logout revokes the current device, a profile password change revokes other devices, and secret-question recovery revokes all devices.
- **Calendar.** Store one Markdown entry per user and date. Change `resources/js/week.js` and `app/Support/WeekCalculator.php` together. Weeks start Monday and belong to the month containing most of their days. Preserve the native date input and touch handling for iOS week navigation.
- **Editor.** Update `markdown.js` when adding Tiptap formats and preserve round-trip behavior. Render previews with Vue nodes through `RichText.vue`. Keep the toolbar inside `DayModal.vue` so it follows the visual viewport.
- **Offline.** The service worker precaches the SPA shell. IndexedDB records and cursors are scoped to `users.id`. Keep weeks read-only until fetched, preserve both texts when edits conflict, and append migrations in `resources/js/offline/migrations.js`.
- **Events.** Store recurrence rules on the server and expand them in `events.js`. Clamp dates in short months, sync soft deletions, and keep reminder controls marked beta until delivery ships. Event editing requires a connection.

See [CLAUDE.md](CLAUDE.md) for implementation background.

## Testing

The repository has no automated test or lint tooling. Follow [CHECKLIST.md](CHECKLIST.md) for authentication and profile changes. For planner changes, verify edits survive week switching and reloads. Test PWA changes from an iOS Home Screen installation of a production build. Edit offline, reconnect, and verify that changes sync.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Add search` or `Update README.md`. Keep each commit focused. In pull requests, describe the user-visible change, link related issues, and list manual checks and results. Include screenshots for visual changes and flag any migrations or configuration changes.
