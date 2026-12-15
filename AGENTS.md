# Repository Guidelines

## Agent Workflow

Edit files directly. The maintainer runs all shell commands, including Git, package installs, builds, linting, tests, and migrations. Report any verification the maintainer needs to run. Use Context7 for library and API documentation, code generation, setup, and configuration guidance.

## Project Structure

Lemonade is a paper-diary-style weekly planner built with Laravel 13, PHP 8.4, Inertia, and Vue 3. Read [README.md](README.md) for product requirements and consult the implementation for current behavior.

- Start with `routes/web.php` for pages and `routes/api.php` for data endpoints. Controllers and models live under `app/`. Scramble generates the restricted API docs at `/docs/api`.
- Find Inertia pages, shared UI, and offline code in `resources/js/{Pages,Components,Layouts,offline}/`. Tailwind 4 tokens live in `resources/css/app.css`. Static assets live in `public/`.

## Local Development and Builds

Use `.env.example` for local configuration and keep credentials out of Git. The maintainer runs these commands from the repository root.

- `docker compose up --build` starts Laravel on port 8000 with MariaDB and Redis. Preserve the dependency health checks because the app migrates at startup.
- `npm ci` installs frontend dependencies from the lockfile.
- `npm run dev` starts Vite with hot reloading.
- `npm run build` creates production assets. Keep `devOptions.enabled` false in `vite.config.js` and stop the Vite dev server before checking the PWA.

## Coding Style and Naming

Follow `.editorconfig` for UTF-8, LF, and four-space indentation, with two spaces for JSON and YAML. Use PascalCase for PHP classes and Vue components and the `use` prefix for composables. In `config/*.php`, keep comment headings in English and descriptions in Russian. Import dayjs through `resources/js/dayjs.js` and import lodash by method.

## Architecture and Data

- **Authentication.** Sanctum accepts Laravel's session for the first-party API. Login always remembers the device. Logout revokes the current device, a profile password change revokes other devices, and secret-question recovery revokes all devices.
- **Calendar.** Store one Markdown entry per user and date. Change `resources/js/week.js` and `app/Support/WeekCalculator.php` together. Weeks start Monday and belong to the month containing most of their days. Preserve the native date input and touch handling for iOS week navigation.
- **Editor.** Update `markdown.js` when adding Tiptap formats and preserve round-trip behavior. Render previews with Vue nodes through `RichText.vue`. Keep the toolbar inside `DayModal.vue` so it follows the visual viewport.
- **Offline.** The service worker caches `/now` navigations across date queries. Search stays in an IndexedDB-backed overlay there. Unfetched weeks are read-only offline. Sync pushes dirty days before pulling changes and resolves conflicts by edit timestamp. Append migrations in `database/migrations/` and `resources/js/offline/migrations.js` to preserve existing data.
- **Events.** Store recurrence rules on the server and expand them in `events.js`. Clamp dates in short months, sync soft deletions, and keep reminder controls marked beta until delivery ships. Event editing requires a connection.

See [CLAUDE.md](CLAUDE.md) for implementation background.

## Testing

The repository has no automated test or lint tooling. Follow [CHECKLIST.md](CHECKLIST.md) for authentication and profile changes. For planner changes, verify edits survive week switching and reloads. Test PWA changes from an iOS Home Screen installation of a production build. Edit offline, reconnect, and verify that changes sync.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Add search` or `Update README.md`. Keep each commit focused. In pull requests, describe the user-visible change, link related issues, and list manual checks and results. Include screenshots for visual changes and flag any migrations or configuration changes.
