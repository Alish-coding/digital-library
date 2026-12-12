# Digital Library: Local Testing Guide

This document records the browser and automated checks performed for the integrated Sprint 1 frontend and the local full-stack setup. It is written for the current repository branch; use the root [README](../README.md#run-the-full-application-locally) to install and start the services.

Verification date: December 12, 2026.

## Local URLs

With the local development services running:

| Page or check | URL | Expected result |
| --- | --- | --- |
| Public home/catalog | [http://localhost:3000/](http://localhost:3000/) | Persian RTL page with public resources and search. |
| Login | [http://localhost:3000/login](http://localhost:3000/login) | Login form. |
| Registration | [http://localhost:3000/register](http://localhost:3000/register) | Registration form. Use a fresh username when creating an account. |
| Resource detail | `http://localhost:3000/resources/<id>` | Public details for the resource ID. Use the ID printed by `python manage.py seed_demo`; ID `2` was the public sample in the verified local database. |
| Missing resource | [http://localhost:3000/resources/999999](http://localhost:3000/resources/999999) | “کتاب پیدا نشد”. |
| Next.js-to-Django health check | [http://localhost:3000/api/v1/health](http://localhost:3000/api/v1/health) | HTTP 200 and a JSON response whose status is `ok`. This also checks the same-origin API proxy. |
| Public catalog API through the proxy | [http://localhost:3000/api/v1/resources](http://localhost:3000/api/v1/resources) | JSON list of currently visible public resources. |
| Search API through the proxy | [http://localhost:3000/api/v1/search?q=Iran](http://localhost:3000/api/v1/search?q=Iran) | JSON search results and pagination metadata; the query may return no results in a newly seeded database. |
| Direct Django health check | [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health) | HTTP 200 and status `ok`. |

Use `localhost:3000` consistently for browser testing. Django trusts this origin for local CSRF-protected requests by default. Opening the frontend under a different host or port can cause expected write requests to fail Django's origin check until the local trusted-origin configuration is updated.

## Browser smoke test

1. Start PostgreSQL, Django and Next.js using the root README instructions.
2. Open the public home URL above. Confirm the page is in Persian, flows right-to-left, and shows the public catalog rather than a connection error.
3. Type a title or a distinctive phrase into the search field and submit it. Confirm the result list changes to matching public resources. Clear the query and confirm the public listing returns.
4. If your local database contains more than one page of public resources, use the pagination controls. Confirm the page indicator and displayed rows change; changing the search query while on a later page should take you back to page 1.
5. Open a visible result. Confirm the detail page shows its public fields. On the verified database, `/resources/2` displayed the sample public book “تاریخ ایران - کتاب عمومی”. The ID can differ in a new database; use the ID printed by `seed_demo` or click a result instead.
6. Open the missing-resource URL. The page should show “کتاب پیدا نشد”.
7. Open `/login` and `/register` and inspect the forms. To test successful account flows, use the local demo credentials created by `seed_demo` or register a fresh username. Do not reuse production credentials in a local test.

The full-stack browser run verified the home/catalog, Persian RTL, search, pagination, resource detail, numeric missing-resource state and API proxy. It used a local PostgreSQL database with the three demo resources plus 21 clearly labeled pagination fixtures. Therefore the exact result count is specific to that database and is not expected on a newly seeded database. The fixture records were deliberately retained in the local database and are not created by `seed_demo`.

### Authentication test status

The backend API was checked for the guest and CSRF paths: an unauthenticated current-user request returned HTTP 401 (`AUTH_REQUIRED`); CSRF bootstrap returned HTTP 200; a write without a CSRF token returned HTTP 403; and a CSRF-protected registration request with invalid input returned HTTP 422 (`INVALID_INPUT`). These are expected protection/validation responses.

A successful login, successful registration, session restoration after refresh and logout were **not repeated in the latest full-stack browser run**. Earlier branch verification notes record a successful authentication flow, but do not treat it as a result of the latest run. The librarian/admin page is also still a Sprint 1 placeholder rather than a complete management interface.

## Automated verification recorded

The following checks completed successfully on the local setup:

| Check | Result |
| --- | --- |
| Backend Django test suite (`python manage.py test`) against PostgreSQL 17 | 77 tests passed. |
| Frontend test suite (`pnpm test`) | 32 tests passed. |
| TypeScript (`pnpm exec tsc --noEmit`) | Passed with no diagnostics. |
| Next.js production build (`pnpm build`) | Passed; routes included `/`, `/admin/resources`, `/login`, `/register` and `/resources/[id]`. |
| Django system check (`python manage.py check`) | Passed. |
| Migration consistency (`python manage.py makemigrations --check --dry-run`) | No model changes detected. |
| Database migrations | Applied successfully to the local PostgreSQL database. |

The project test commands are defined in `frontend/package.json`; backend requirements are in `backend/requirements.txt`. From the relevant directory, run `pnpm test`, `pnpm exec tsc --noEmit`, and `pnpm build` in `frontend/`, and `python manage.py test` in `backend/` with the backend virtual environment activated and PostgreSQL running.

Test source links: [API client](tests/api-client.test.ts), [auth routing](tests/auth-routing.test.ts), [server health](tests/server-health.test.ts), [public catalog](tests/public-catalog.test.ts), [catalog errors](tests/public-catalog-errors.test.ts), [pagination](tests/public-pagination.test.ts), [backend test suite](../backend/catalog/tests/), and [Django config tests](../backend/config/tests/).

## Known issue observed

A non-numeric resource path such as `/resources/not-a-number` displayed the generic server-connection error rather than the missing-resource message. The numeric missing ID `/resources/999999` displayed the expected “کتاب پیدا نشد” message. This issue was documented, not changed as part of the run-and-verify task.

## Demo data and credentials

`python manage.py seed_demo` creates `demo_reader`, `demo_librarian` and `demo_librarian_b`, plus a draft, a public sample and a restricted sample. The demo accounts use the strong password you provide in the local `LIBRARY_DEMO_PASSWORD` environment variable when seeding. The command prints the resource IDs. If the accounts already exist, rerunning the command does not reset their passwords. Never copy passwords or secret values into this document or commit them.

The `demo_reader` account is intended for ordinary-user checks. The librarian accounts are scoped to their respective demo collections. A public visitor can test catalog pages without signing in. The current librarian frontend is not a full book-management workflow.

## Stop services safely

Stop Django and Next.js with `Ctrl+C` in their respective terminals. Stop the PostgreSQL container with `docker stop digital-library-local-postgres`. The named Docker volume preserves its data for the next run. Do not delete the volume or flush the database unless you intentionally want to erase local development data.
