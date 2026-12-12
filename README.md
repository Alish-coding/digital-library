# Digital Library — Team Quick Guide

Build a Persian digital library. A librarian adds books. Visitors search and see the books they have permission to see. Use **Next.js** for the website, **Django + Django Ninja** for the server, and **PostgreSQL** for the database.

## Where do I start coding?

| What you want to change | Open this file |
| --- | --- |
| Home page and future public search | [frontend/app/page.tsx](frontend/app/page.tsx) |
| Shared header and Persian right-to-left layout | [frontend/app/layout.tsx](frontend/app/layout.tsx) |
| Librarian book pages | [frontend/app/admin/resources/page.tsx](frontend/app/admin/resources/page.tsx) |
| Start Django or run a migration | [backend/manage.py](backend/manage.py) |
| Add API routes | [backend/config/api.py](backend/config/api.py) |
| Add database models | [backend/catalog/models.py](backend/catalog/models.py) |

Next.js opens `app/page.tsx` at `/`. Django starts through `manage.py` and sends each URL to the matching function. The starter includes the home and librarian pages, an API health check and a CSRF token route. This branch includes the librarian catalog, draft, file confirmation, publication and public catalog APIs, plus session-based registration, login and logout. The upload endpoint and remaining frontend screens are separate Sprint 1 tasks.

## Open the starter on your computer

Install Node.js 22.13 or newer and the pnpm version listed in `frontend/package.json` (pnpm 11.25.0). The frontend lives in `frontend/`; no backend services are needed to open its start page. Python 3.12 or 3.13 and PostgreSQL are only needed for the Django backend. There is no hosted demo. The GitHub page shows the source code.

In one terminal, from the repository folder:

```bash
cd frontend
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). The pages open while Django is off. The connection button checks Django after it starts. To verify the optimized production build, run `pnpm build` from `frontend/`.

## Run the full application locally

The website is a Next.js frontend, Django API and PostgreSQL database. The frontend proxies `/api/v1/*` requests to Django at `http://127.0.0.1:8000` by default. Start PostgreSQL and Django before testing API-backed pages. Keep the frontend and backend terminals open while you use the app. No separate Redis, Celery or RQ service is configured in the checked local development path.

### Requirements

- Docker Desktop with Linux containers, for the PostgreSQL 17 development database. The database port is bound to `127.0.0.1` only.
- Python 3.12 or 3.13 and the backend requirements in `backend/requirements.txt`.
- Node.js 22.13 or newer and pnpm 11.25.0, as declared in `frontend/package.json`.
- The ports `5432` (PostgreSQL), `8000` (Django) and `3000` (Next.js) must be available. The project proxy can be changed with `DJANGO_ORIGIN` if Django runs elsewhere.

These steps use PowerShell on Windows. Do not put real passwords in Git, command history, screenshots or chat. `backend/.env` is local configuration and must remain untracked.

### 1. Start PostgreSQL

For a first-time setup, choose a local-only database password and create a persistent PostgreSQL 17 container and volume:

```powershell
$dbPassword = Read-Host "Choose a local PostgreSQL password"
docker run --name digital-library-local-postgres `
  --env POSTGRES_DB=library_dev `
  --env POSTGRES_USER=library_dev `
  --env POSTGRES_PASSWORD=$dbPassword `
  --publish 127.0.0.1:5432:5432 `
  --volume digital-library-local-postgres-data:/var/lib/postgresql/data `
  --detach postgres:17
```

Wait for the database to become ready:

```powershell
docker exec digital-library-local-postgres pg_isready -U library_dev -d library_dev
```

Expected output includes `accepting connections`. On later runs, start the existing container instead of creating another one:

```powershell
docker start digital-library-local-postgres
```

If the first-time `docker run` command reports that the container name is already in use, do not delete the container or volume; use `docker start digital-library-local-postgres` instead.

The named volume preserves database contents when the container is stopped. Do not remove the volume to stop the app.

### 2. Configure and migrate Django

In a new PowerShell terminal, from the repository root. If your installed Python is 3.12 rather than 3.13, use `py -3.12` in the first command.

```powershell
cd backend
if (-not (Test-Path .venv)) { py -3.13 -m venv .venv }
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

If `.venv` or `.env` already exists, keep it; do not overwrite local configuration. Edit `backend/.env` and set `DB_PASSWORD` to the same password used when the PostgreSQL container was first created. The example file sets the database name, user, host and port to the project's local defaults. Keep `DJANGO_DEBUG=1` for local development only.

If PowerShell blocks activation because of the execution policy, allow scripts for the current terminal only, then activate again:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Apply database migrations and check Django:

```powershell
python manage.py migrate
python manage.py check
```

To create sample accounts and books on a new local demo database, set a strong local password and seed the data:

```powershell
$env:LIBRARY_DEMO_PASSWORD = Read-Host "Choose a strong demo-account password"
python manage.py seed_demo
```

The command prints the sample resource IDs. The `demo_librarian`, `demo_librarian_b` and `demo_reader` accounts use the `LIBRARY_DEMO_PASSWORD` value. Keep that value available for local sign-in; rerunning the seed command does not change passwords on accounts it already created.

Start the backend and leave this terminal running:

```powershell
python manage.py runserver 127.0.0.1:8000
```

### 3. Start Next.js

In another PowerShell terminal, from the repository root. The following uses the exact pnpm version pinned by this project without requiring a global pnpm install:

```powershell
cd frontend
npx --yes pnpm@11.25.0 install --frozen-lockfile
npx --yes pnpm@11.25.0 dev
```

Open [http://localhost:3000](http://localhost:3000). Check the API proxy at [http://localhost:3000/api/v1/health](http://localhost:3000/api/v1/health); a healthy response contains `"status":"ok"`. The Django API is also directly available at [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health).

On the Windows development machine used for the documented verification, Node.js 23.0.0 required `NODE_OPTIONS=--experimental-sqlite` when invoking pnpm 11.25.0. If you use that Node version and pnpm reports that SQLite is unavailable, set this before running the pnpm commands above, then rerun them:

```powershell
$env:NODE_OPTIONS = '--experimental-sqlite'
```

Most users should use a supported Node.js release and will not need that workaround. If you changed the Django origin or frontend port, update `DJANGO_ORIGIN` and `DJANGO_CSRF_TRUSTED_ORIGINS` to match; the browser origin must be trusted by Django for write requests.

### Stop and restart

Press `Ctrl+C` in the Next.js and Django terminals. Stop PostgreSQL without deleting its data:

```powershell
docker stop digital-library-local-postgres
```

Restart later with `docker start digital-library-local-postgres`, then start Django and Next.js again. Do not run `docker volume rm`, `docker compose down -v`, or Django `flush` unless you intentionally want to delete local data.

For browser steps, expected results, the test report and known limitations, see [frontend/TESTING.md](frontend/TESTING.md).

### S1-02 — Frontend setup verification

- Branch: `task/s1-02-frontend-setup` (based on the latest `origin/main`; no separate S1-01 branch was present).
- Changed files: `README.md`, `frontend/AGENTS.md`.
- Results: `pnpm install` succeeded with pnpm 11.25.0; `pnpm dev` served the existing home page at `http://localhost:3000` (HTTP 200), and browser inspection found no console errors; `pnpm build` compiled successfully and completed TypeScript checks.
- Commit: `766e78e091535150b0058047c76551f1fe834e8e` — `docs: document frontend setup and verification`.
- PR: [#11](https://github.com/Alish-coding/digital-library/pull/11) is open and targets `main`.

### S1-11a — Shared API request client

- Branch: `task/s1-11a-api-client`, based on `task/s1-02-frontend-setup` to retain the frontend setup work.
- Commit: `0c678e68f033c9ed0dbdbd0dd9782963770fc1e6` — `feat: add shared API request client`.
- Changed files in that commit: `frontend/lib/api-client.ts`, `frontend/tests/api-client.test.ts`.
- Documentation commit: `23640c2c77b5d859372378c59edf26a2859128ab` — `docs: record shared API client verification`; changed `README.md`. No tests were rerun for this documentation-only commit.
- Documentation commit: `17fc94737323b35f05745b3c1d8fccf5ed2990b8` — `docs: record published API client branch and PR blocker`; changed `README.md`. No tests were rerun for this documentation-only commit.
- Implementation: typed `apiRequest`, `initializeCsrf` (including explicit forced refresh), and `getCurrentUser`; same-origin `/api/v1` fetches, session cookies, CSRF for unsafe methods, JSON and FormData support, preserved response envelopes, 204 handling, and normalized errors.
- Verification: `pnpm test` — 17 passed; `pnpm build` — passed; `pnpm exec tsc --noEmit` — passed. Tests use isolated fetch mocks; live Django integration was not run.
- Reference note: the supplied `پروژه.pdf` text extraction was unreadable. The implementation follows the readable English `CONTRACTS.md` and `SETUP.md` API/session requirements.
- Remote branch: published as `origin/task/s1-11a-api-client`.
- Pull request: not created. The GitHub CLI push was rejected with HTTP 403 for the configured GitHub account; GitHub Desktop successfully published the branch and opened the comparison page, but the browser is signed out and no GitHub login is saved in the browser vault. The compare target is `task/s1-02-frontend-setup`.

### Authentication prerequisites and backend integration

- Integration branch: `integration/auth-prerequisites`, based on `task/s1-11a-api-client` at `cbd49716cb62790eacc693e88ecae765afe42f6e`; S1-11a implementation commit `0c678e68f033c9ed0dbdbd0dd9782963770fc1e6` remains in its ancestry.
- S1-06 source: session-auth commit `7deee2b43e1545ef70d255ef957e423c985b3d6c` on `origin/feature/S1-06-auth-session` (tip `f954a14d148135b98ef701f2eb3243c69879b142`). Its net changes from common base `d2c8475310b36b9fc9870a0b3ed50df429fd3bd1` are backend-only. The original prerequisite branches are preserved; the auth behavior was ported into this integration branch rather than merging unrelated/reverted branch history.
- Backend files integrated: `backend/catalog/auth_views.py`, `backend/catalog/authentication.py`, `backend/catalog/rate_limits.py`, `backend/catalog/tests/test_auth_api.py`, `backend/config/api.py`, `backend/config/settings.py`, and `backend/config/urls.py`. Existing public catalog/draft routers and API error contracts are retained while adding CSRF-protected registration/login, session-backed current-user/logout routes, user/role serialization, and auth throttling. No models, migrations, or backend dependency files changed.
- Focused backend verification: `config.tests`, `config.tests.test_error_contract`, and `catalog.tests.test_auth_api` — 16 tests passed using the project virtualenv and a temporary SQLite test settings override. Django system checks passed. A live HTTP smoke test against an isolated SQLite database passed: register 201, login 200, current-user 200, logout 204, and current-user 401 after logout. Neither the local PostgreSQL database nor repository `.env` was used or changed.
- A broader 38-test SQLite run was attempted; 9 errors were backend-dialect/concurrency limitations in existing public-search and concurrent-draft tests (PostgreSQL-specific search SQL and SQLite locking), not auth-test failures. Those tests require the configured PostgreSQL environment and must be rerun there.
- Backend integration commit: `6ea535a` — `feat: integrate session authentication backend`; changed the seven backend files listed above plus `README.md`. The backend files and focused test results are recorded alongside this integration.

### Authentication flow — frontend implementation

- Branch: `task/authentication-flow`, based on `integration/auth-prerequisites`. Both S1-06 (`7deee2b43e1545ef70d255ef957e423c985b3d6c`) and S1-11a (`0c678e68f033c9ed0dbdbd0dd9782963770fc1e6`) are ancestors; the original prerequisite branches were not modified.
- Frontend implementation commit: `1bb54af` — `feat: add frontend authentication flow`; changed `frontend/app/auth-provider.tsx`, `frontend/app/site-navigation.tsx`, `frontend/app/login/page.tsx`, `frontend/app/register/page.tsx`, `frontend/app/admin/resources/page.tsx`, `frontend/app/layout.tsx`, `frontend/app/globals.css`, `frontend/lib/auth-routing.ts`, `frontend/tests/auth-routing.test.ts`, and `README.md`. `pnpm test` — 21 passed; `pnpm exec tsc --noEmit` — passed; `pnpm build` — passed. No tests were rerun for the following documentation-only commit.
- Registration and login use the existing shared `apiRequest`; login explicitly refreshes CSRF after session creation and calls `getCurrentUser` via the auth provider before redirecting. The provider restores session state from `/users/me` on load, treats 401 as signed out, and avoids showing authenticated navigation while the session is pending. Logout uses `/auth/logout`. Librarian/admin roles use the existing `/admin/resources` route; ordinary or unknown roles go to `/`. The librarian area waits for restoration and redirects guests to login and non-librarians home. These client-side guards are for navigation only; Django remains the authorization boundary.
- Browser smoke check rendered `/login` and `/register`; registration labels, required inputs, types, and autocomplete values were present. The initial browser check was performed before Django started; the subsequent live HTTP smoke test verified the registration/login/session/logout API sequence.
- Backend focused verification remains 16 tests passed under temporary SQLite settings. Docker/PostgreSQL was unavailable, and PostgreSQL-specific catalog search/concurrent-draft checks still need the project PostgreSQL environment.

### Sprint 1 — independent frontend completion branch

- Branch: `task/sprint1-frontend-completion`, created from `task/authentication-flow` at `2aa6f12bfff70954d8f2977afb9e39803601fdbc`. That base already contains the required setup, API-client, session-authentication, and authentication-flow dependencies from `task/s1-02-frontend-setup`, `task/s1-11a-api-client`, `integration/auth-prerequisites`, and `origin/feature/S1-06-auth-session`; no dependency branch was rewritten or merged during this work.
- `7ce61c6452a79e22a45f07d3aa73cb9e3ebe389d` — `fix(frontend): route logout through shared API client`; changed `frontend/lib/api-client.ts` and `frontend/app/auth-provider.tsx` so logout uses the shared client and the documented bodyless POST contract.
- `ec9c95c84bf6ad4937706e0f911c47ba0ff8f19b` — `feat(frontend): add public catalog and resource details`; changed `frontend/app/page.tsx`, `frontend/app/resources/[id]/page.tsx`, `frontend/lib/public-catalog.ts`, `frontend/app/globals.css`, and the three catalog/error/pagination test files. The home page now uses the real public list/search endpoints with cancellation-safe requests, query validation, server pagination, and distinct loading/empty/error states. The detail route uses the public detail endpoint and only renders fields from its public response; a 404 displays exactly `کتاب پیدا نشد`.
- Frontend verification on pnpm 11.25.0: `pnpm install --frozen-lockfile` succeeded; `pnpm test` — 32 passed; `pnpm exec tsc --noEmit` — passed; `pnpm build` — passed and includes `/resources/[id]`.
- Backend verification against an isolated PostgreSQL 17 container matching CI: `manage.py check` — passed; `manage.py makemigrations --check --dry-run` — no changes; `manage.py test` — 77 passed. The PostgreSQL test database is disposable and was destroyed by Django after the run. SQLite is not a valid substitute for the PostgreSQL-specific search and concurrency tests.
- Live checks: through the same-origin Next.js proxy, health returned HTTP 200. Browser auth UI verified registration redirect, rejected credentials, successful login, username/session restoration after reload, and logout removing authenticated navigation. The flow was exercised both through the existing port-3000 dev proxy and a separate Next.js instance proxying to isolated PostgreSQL 17; the PostgreSQL-backed run explicitly trusted its local port-3001 origin for CSRF. API results were register 201, invalid login 401, login 200, `/users/me` 200 before and after reload, logout 204, then `/users/me` 401. For public-catalog browser verification, 21 synthetic published resources were inserted only into the disposable PostgreSQL database: listing showed 20 rows and page 1 of 2; search showed 21 total, next/previous displayed 1/20 rows with the correct page count, and changing the query on page 2 reset to page 1. Opening `/resources/21` rendered its real public detail fields. A missing resource rendered exactly `کتاب پیدا نشد`; all checked public pages had `lang=fa` and `dir=rtl`.
- Known limits: librarian/admin role navigation was covered by unit tests but was not browser-tested with staff accounts. No backend source, schema, or migration changes were needed; the isolated PostgreSQL container and its synthetic records were removed after verification.
- Branch restrictions honored: no push, pull request, merge, or changes to `main` or another task branch.

In your local PostgreSQL admin session (`psql`), run these commands. The password prompt keeps the password out of your command history.

```sql
CREATE ROLE library_dev LOGIN;
\password library_dev
CREATE DATABASE library_dev OWNER library_dev;
```

In a second terminal, from the repository folder:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

On Windows PowerShell, use `py -m venv .venv`, then `.\.venv\Scripts\Activate.ps1` and `Copy-Item .env.example .env`.

Edit `backend/.env` and set `DB_PASSWORD` to your local password. Then, from `backend/` in the same terminal:

```bash
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

Back on the home page, click **بررسی اتصال به سرور**. Next.js forwards the request to Django. The team should commit a small change on its own branch and open a pull request when it works.

## Starter demo data

On a local demo database, activate the backend virtual environment and apply the migrations. Keep `DJANGO_DEBUG=1`. Set `LIBRARY_DEMO_PASSWORD` to a strong local password in your shell or local `backend/.env`, then run `python manage.py seed_demo` from `backend/`.

The command creates `demo_librarian` for the history collection, `demo_librarian_b` for the science collection, and `demo_reader` as a regular account. To test signup, use a fresh username. The command prints the IDs of a draft, a published public book, and a published restricted book. Their sample PDFs stay in private storage under `backend/private_media/` by default. Repeating the command with the same sample names reuses the records and keeps existing passwords.

## Before you merge

GitHub Actions runs the Django checks, migrations on a temporary PostgreSQL database, backend tests, frontend tests and the Next.js build. It runs on pushes and pull requests. See the [Actions tab](https://github.com/Alish-coding/digital-library/actions).

- Keep each commit focused on one change. Write a short message that names what changed, such as `Add category model and validation tests`. Add a commit body when the reason or a trade-off needs explanation.
- Give each change a clear purpose and use names that explain what the code handles.
- Keep page rendering in Next.js, business rules in Django services, and database work in models or repository functions.
- Add a unit test when you change a business rule. Cover the normal case plus a rejection or edge case. Use an API or database test when the parts need to work together.
- Ask one teammate to review. Merge after the checks are green. Keep secrets, private files and real user data out of the repository.

To run the tests locally, use `python manage.py test` in `backend/` with the virtual environment active and the local settings configured. Use `pnpm test` in `frontend/`.

## Four sprints

| Sprint | What we show at the end |
| --- | --- |
| **1 · Required** | A librarian signs in, adds a book, uploads and confirms its file, and publishes it. A guest finds the book. |
| **2 · Required** | Accounts, subscriptions and permissions work. Staff can manage and archive books, import in batches and replace files. Persian search adds filters and searches inside files. |
| **3 · Required** | Users can preview, read or download PDF and EPUB according to their permissions. Finish reports, security checks, backup, tests and the final demo. |
| **4 · Optional** | Pick extras if the required work is ready, such as OCR for scans, automated browser tests or smart search. |

## Sprint 1 — Who does what?

| Who | Do this | When to connect your work |
| --- | --- | --- |
| **Ali Shahbazi · Database and books** | Set up the database. Build drafts, scope checks, file confirmation, publishing and public search. Prepare the demo data and run final acceptance. | Agree on book fields with Nastaran Emami and Mahtab Ranjbar. Connect publishing after file confirmation works. |
| **Nastaran Emami · Backend, login and files** | Start Django. Build registration, login and logout. Validate PDF/EPUB, reject duplicates and store files privately. Use Ali’s scope guard and return the pending file version ID and job ID. | Use Ali Shahbazi's book tables. Check login with Alireza Derisavi and test uploads with Mahtab Ranjbar. |
| **Alireza Derisavi · Public frontend** | Start Next.js. Build signup, login, search and book details. Make the shared code that calls the server. | Start with example responses. Connect login with Nastaran Emami and search with Ali Shahbazi. |
| **Mahtab Ranjbar · Librarian frontend** | Build the book list and form, then add Upload, Confirm and Publish. Test the panel. | Start with an example draft. Use Alireza Derisavi's shared client, Ali Shahbazi's draft and publish calls, and Nastaran Emami's upload call and Ali Shahbazi's confirm call. |

## What the screens send

Use `/api/v1` before the paths below. Send a fresh CSRF token on writes. The token is a safety check supplied by Django. The browser calls Next.js on the same address as the website, and Next.js forwards those calls to Django. Fetch `GET /auth/csrf` before the first write and again just after login. Keep the login cookie managed by the browser.

| Step | Send | Expect back |
| --- | --- | --- |
| Account | `POST /auth/register` with username, email and password. `POST /auth/login` with username and password. | Account details. Login also starts the session. Use `GET /users/me` on reload and `POST /auth/logout` to leave. |
| Draft | `POST /admin/resources` with the collection ID. Add title, language and category now or later with `PATCH /admin/resources/{id}`. Edits include the version you last saw. | Book ID and current version. |
| File | `POST /admin/resources/{id}/files` with a form field named `file`. Then `POST /admin/resources/{id}/files/{version_id}/confirm` with JSON `{"expected_version": 1}` (use the actual book version). | First the pending file ID, then the updated book and new version. |
| Publish | `POST /admin/resources/{id}/publish` with JSON `{"expected_version": 2}` (use the actual version) and a UUID in the `Idempotency-Key` header. Keep the same key and version for a retry. | The published book. Incomplete books stay as drafts. |
| Search | `GET /search?q=Iran`, then `GET /resources/{id}` to open a result. | Visible books and their count, then the selected book's details. |

For the server, keep three jobs clear: `upload_resource_file(user, book_id, file)` returns a pending file ID. `publish_resource(user, book_id, version, key)` checks the book and returns its new state. `search_resources(user, query, page, page_size)` returns only the books that user may see. Django checks permissions even if someone skips the website.

Public catalog routes use page 1 and 20 books by default. Page sizes range from 1 to 100. A blank search lists visible books. A query can contain up to 200 characters. Search matches title, author, publisher, keywords and description. Results use the newest creation time first, then the highest ID.

Search accepts 60 requests per minute per connecting IP in the local setup. Multi-process deployments need a shared Django cache for the throttle. Behind a proxy, the connecting IP can be the proxy address.

## What counts as done?

Try publishing an incomplete book and uploading a bad or duplicate file. Each should fail clearly. Then publish a valid book, log out and find it by title. A guest should never see a draft or a private file link. Keep the file private even after its description is published. Use real data for this demo and record what passed and what still needs work.

This is a starting plan. The instructor's PDF contains the full requirements. Registration, login, session restoration and logout are implemented on `task/authentication-flow`; full Sprint 1 acceptance and PostgreSQL verification remain.
