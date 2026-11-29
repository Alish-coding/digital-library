# Digital Library — Team Quick Guide

Build a Persian digital library. A librarian adds books. Visitors search and see the books they have permission to see. Use **Next.js** for the website, **Django + Django Ninja** for the server, and **PostgreSQL** for the database.

## Repository folders

- `frontend/` is where Member 3 starts the Next.js app.
- `backend/` is where Member 2 starts the Django app with Member 1.

## Four sprints

| Sprint | What we show at the end |
| --- | --- |
| **1 · Required** | A librarian signs in, adds a book, uploads and confirms its file, and publishes it. A guest finds the book. |
| **2 · Required** | Accounts, subscriptions and permissions work. Staff can manage and archive books, import in batches and replace files. Persian search adds filters and searches inside files. |
| **3 · Required** | Users can preview, read or download PDF and EPUB according to their permissions. Finish reports, security checks, backup, tests and the final demo. |
| **4 · Optional** | Pick extras if the required work is ready, such as OCR for scans, automated tests or smart search. |

## Sprint 1 — Who does what?

| Who | Do this | When to connect your work |
| --- | --- | --- |
| **1 · Database and books** | Set up the database. Build draft creation, editing, publishing and public search. Set up the team board. | Agree on book fields with 2 and 4. Connect publish after 2 can confirm a file. |
| **2 · Server, login and files** | Start Django. Build registration, login and logout. Validate PDF/EPUB, reject duplicates and store files privately. Let authorized librarians confirm an upload. | Use 1's book tables. Check login through Next.js with 3. Test uploads with 4. |
| **3 · Public pages** | Start Next.js. Build signup, login, search and book details. Make the shared code that calls the server. | Start with example responses. Connect login when 2 is ready, and search when 1 is ready. |
| **4 · Librarian pages** | Build the book list and form, then add Upload, Confirm and Publish. Lead the demo. | Start with an example draft. Use 3's shared code, 1's draft and publish calls, and 2's upload and confirm calls. |

## What the screens send

Use `/api/v1` before the paths below. Send a fresh CSRF token on writes. The token is a safety check supplied by Django. The browser calls Next.js on the same address as the website, and Next.js forwards those calls to Django. Fetch `GET /auth/csrf` before the first write and again just after login. Keep the login cookie managed by the browser.

| Step | Send | Expect back |
| --- | --- | --- |
| Account | `POST /auth/register` with username, email and password. `POST /auth/login` with username and password. | Account details. Login also starts the session. Use `GET /users/me` on reload and `POST /auth/logout` to leave. |
| Draft | `POST /admin/resources` with the collection ID. Add title, language and category now or later with `PATCH /admin/resources/{id}`. Edits include the version you last saw. | Book ID and current version. |
| File | `POST /admin/resources/{id}/files` with a form field named `file`. Then `POST /admin/resources/{id}/files/{version_id}/confirm` with the last book version. | First the pending file ID, then the updated book and new version. |
| Publish | `POST /admin/resources/{id}/publish` with the latest book version and one request key per publish attempt. Keep the same key if you retry. | The published book. Incomplete books stay as drafts. |
| Search | `GET /search?q=Iran`, then `GET /resources/{id}` to open a result. | Visible books and their count, then the selected book's details. |

For the server, keep three jobs clear: `upload_resource_file(user, book_id, file)` returns a pending file ID. `publish_resource(user, book_id, version, key)` checks the book and returns its new state. `search_resources(user, query, page, page_size)` returns only the books that user may see. Django checks permissions even if someone skips the website.

## What counts as done?

Try publishing an incomplete book and uploading a bad or duplicate file. Each should fail clearly. Then publish a valid book, log out and find it by title. A guest should never see a draft or a private file link. Keep the file private even after its description is published. Use real data for this demo and record what passed and what still needs work.

This is a starting plan. The instructor's PDF contains the full requirements. The setup and login flow still need a real browser test once the app exists.
