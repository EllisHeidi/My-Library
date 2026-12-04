# The Reading Room

A private, single-reader digital library. Upload PDFs, read them in an immersive
reader, keep bookmarks, highlights and notes, and pick up exactly where
you left off on any device — online or offline.

**Stack:** React 19 · TypeScript · Vite · Tailwind CSS 4 · Supabase (Auth, Postgres, Storage) · pdf.js · PWA (Workbox) · Vercel

---

## Contents

1. [Configure Supabase](#1-configure-supabase)
2. [Create the database tables](#2-create-the-database-tables)
3. [Run migrations](#3-run-migrations)
4. [Storage buckets](#4-storage-buckets)
5. [Storage policies](#5-storage-policies)
6. [Environment variables](#6-environment-variables)
7. [Connect GitHub to Vercel](#7-connect-github-to-vercel)
8. [Deploy](#8-deploy)
9. [Local development](#local-development)
10. [How it works](#how-it-works)
11. [Security model](#security-model)

---

## 1. Configure Supabase

1. Create a project at [supabase.com](https://supabase.com/dashboard) (any region near you).
2. **Create your account** — this is the only account the library will ever have:
   *Authentication → Users → Add user → Create new user*. Enter your email and a strong
   password and tick **Auto Confirm User**.
3. **Turn off public sign-ups:** *Authentication → Sign In / Providers → Email* and
   disable **Allow new users to sign up**. The app has no registration screen; this
   makes sure nobody can create an account through the API either.
4. **Password recovery redirect:** *Authentication → URL Configuration*
   - **Site URL:** your production URL, e.g. `https://reading-room.vercel.app`
   - **Redirect URLs:** add `https://reading-room.vercel.app/reset-password` and
     `http://localhost:5173/reset-password` (for local development).

## 2. Create the database tables

Everything — tables, indexes, constraints, Row Level Security, functions, storage
buckets and storage policies — is in one migration:

```
supabase/migrations/20261203000000_initial_schema.sql
```

| Table | Purpose |
|---|---|
| `profiles` | Your name, email, avatar path and synced preferences |
| `books` | Title, author, description, cover path, PDF path, size, pages, ISBN, year, favourite |
| `reading_progress` | Current page, percentage, last read, completed (one row per book) |
| `collections` | Your shelves (names unique, case-insensitive) |
| `book_collections` | Many-to-many links (unique per book + collection) |
| `bookmarks` | Page bookmarks with an optional description (unique per page) |
| `notes` | Page notes, highlights (with page-relative rectangles) and quotes |
| `reading_activity` | Pages and time read per book per day (powers Statistics) |

Child tables reference books and collections through **composite foreign keys**
`(book_id, user_id)`, so the database itself rejects any row pointing at a book
that belongs to a different user. Deleting a book cascades to its progress,
bookmarks, notes, activity and collection links.

## 3. Run migrations

**Option A — SQL editor (simplest):** open *SQL Editor → New query*, paste the whole
contents of the migration file and press **Run**.

**Option B — Supabase CLI:**

```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

**Optional hardening:** after your account exists, run
`supabase/optional/single_user_lock.sql` in the SQL editor. It adds a trigger that
refuses any further accounts at the database level, even if sign-ups were
re-enabled by mistake.

## 4. Storage buckets

The migration creates three **private** buckets — you do not need to create them by hand:

| Bucket | Contents | Limits |
|---|---|---|
| `books` | Your PDFs | `application/pdf` only; size limited by your project's global limit |
| `covers` | Generated or uploaded covers | JPEG / PNG / WebP, 5 MB |
| `avatars` | Your profile portrait | JPEG / PNG / WebP, 5 MB |

Files are stored as `<your-user-id>/<book-id>/<file>`. Nothing is public; the app
reads files through short-lived **signed URLs** (2 hours for PDFs, 6 days for covers).

**Large PDFs:** the free plan caps any single file at **50 MB**. On the Pro plan you
can raise it under *Storage → Settings → Upload file size limit*, then raise
`VITE_MAX_UPLOAD_MB` to match. Uploads use Supabase's resumable (TUS) endpoint, so
large files upload in 6 MB chunks, survive brief network drops, show progress and
can be cancelled.

## 5. Storage policies

Also created by the migration, on `storage.objects`, for the `authenticated` role only:

- **select / insert / update / delete** are allowed only when the bucket is one of
  `books`, `covers`, `avatars` **and** the first folder of the path equals
  `auth.uid()`.

To verify: *Storage → Policies* should list four policies named
`reading room: … own files`, and each bucket should show **Private**.

## 6. Environment variables

Copy `.env.example` to `.env.local` for local work, and add the same keys in Vercel.

| Variable | Where to find it | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | *Project Settings → API → Project URL* | Required |
| `VITE_SUPABASE_ANON_KEY` | *Project Settings → API → anon / publishable key* | Required. Safe in the browser: RLS and private buckets protect everything |
| `VITE_MAX_UPLOAD_MB` | — | Optional, default `50` |

> **Never** add the `service_role` / secret key anywhere in this project. The app
> does not need it, and anything prefixed `VITE_` ends up in the browser bundle.

## 7. Connect GitHub to Vercel

1. Push this repository to GitHub.
2. In [Vercel](https://vercel.com/new) choose **Add New → Project** and import the repository.
3. Vercel detects **Vite** automatically (`vercel.json` also pins it):
   - Build command: `npm run build`
   - Output directory: `dist`
4. Under **Environment Variables**, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (and optionally `VITE_MAX_UPLOAD_MB`) for **Production**
   and **Preview**.

## 8. Deploy

Click **Deploy**. Every push to `main` then redeploys automatically; other branches
get preview URLs.

After the first deploy:

1. Put the production URL in Supabase *Authentication → URL Configuration* (step 1.4).
2. Open the site, sign in, and add your first PDF.
3. **Install it:**
   - **Android / Chrome / Edge (Windows):** *Install app* from the address bar or menu.
   - **iPhone / iPad:** Safari → Share → **Add to Home Screen**.
   - **macOS:** Safari → File → **Add to Dock**, or Chrome → *Install*.

`vercel.json` rewrites all routes to `index.html` (client-side routing), serves
`sw.js` uncached so updates arrive promptly, caches hashed assets for a year, and
sets security headers. When a new version is deployed, the open app offers a
**Reload** prompt.

---

## Local development

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase URL and anon key
npm run dev                  # http://localhost:5173
```

| Script | |
|---|---|
| `npm run dev` | Dev server (no service worker — offline features need a build) |
| `npm run build` | Type-check and production build to `dist/` |
| `npm run preview` | Serve the production build locally, including the service worker |
| `npm run typecheck` | TypeScript only |
| `npm run icons` | Regenerate the PNG app icons from the drawn mark (uses `sharp`) |

## How it works

**Uploads.** Drop PDFs anywhere in the app, or use **Add books**. Each file is
checked (extension, MIME type, `%PDF-` signature, size). pdf.js reads its title,
author, subject, creation year and page count, and renders page 1 as the cover. You
can edit everything, add a custom cover, assign collections and mark favourites
before saving. Covers can be changed later from the book page (**Change cover**): search
Open Library, upload or paste an image, or use any page of the PDF. If any step fails after the PDF is uploaded, the uploaded files are
removed again, so storage and database never drift apart.

**Reading.** pdf.js renders each page to a HiDPI canvas with a selectable text layer.
The reader offers continuous or single-page layouts, fit-width, fit-page or
percentage zoom, full-text search, fullscreen, and page tones (original, sepia,
night). Controls hide while you read and return on movement or a tap.

| Key | Action |
|---|---|
| ← → / J K | Previous / next page |
| Space | Next page (single-page layout) |
| Home / End | First / last page |
| + − 0 | Zoom in / out / fit width |
| B | Bookmark this page |
| N | Notes panel |
| / or Ctrl+F | Search the book |
| F | Fullscreen |
| M | Switch layout |

Select text on a page to **highlight** it in one of four colours, optionally with
a note. Highlights are stored as rectangles relative to the page, so they stay
aligned at any zoom.

**Progress and sync.** Every page change is written to IndexedDB at once, then sent
to Supabase about 2 seconds after you settle, so rapid page-turning makes one request
rather than dozens. It is also saved when you leave the reader or switch apps. The
server function `sync_reading_progress` applies **"most recent reading wins"**, so a
device that was offline can never overwrite newer progress from another device.
Reaching the last page marks the book finished.

**Offline.** The app shell is precached by the service worker, so the app opens with
no connection. Choose **Download for offline** on a book to store its PDF and cover
in IndexedDB. Downloaded books open offline, progress and reading time are queued
locally, and everything syncs when the connection returns. The library list is
cached too, so you can browse it offline. Manage downloads under
*Settings → On this device*.

**Data.** *Settings → Your data* offers a metadata export (JSON), a complete backup
(ZIP with every PDF and cover), restore from either (it merges and never deletes),
a storage usage check, and a clean-up for stray files left by interrupted uploads.

## Security model

- **Auth:** email and password only. There is no sign-up screen; public sign-ups are
  disabled in Supabase, and the optional lock trigger blocks them in the database too.
  Sessions persist and refresh automatically. Every app route except sign-in and
  password recovery requires a session.
- **Database:** RLS is enabled on every table. Each table allows
  select/insert/update/delete only where `user_id = auth.uid()`. The `anon` role has
  all table privileges revoked. Composite foreign keys stop any cross-user link.
- **Storage:** all three buckets are private, with per-user folder policies. PDFs are
  only reachable through short-lived signed URLs.
- **Validation:** database CHECK constraints on lengths, ranges, ISBN format, colours
  and note kinds; client-side validation of every form and file.
- **Device data:** signing out flushes unsynced progress, then deletes this device's
  downloaded books, cached library and signed-URL cache.
- **Cover search:** *Change cover → Find online* searches Open Library (openlibrary.org).
  Only the words in the search box are sent, and only when you open that tab or press
  Search. The chosen image is copied into your private `covers` bucket.
- **Headers:** `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a
  permissions policy, set via `vercel.json`. The site is marked `noindex`.

## Project structure

```
src/
  components/   books/ (covers, cards, dialogs) · reader/ (page renderer, side panel)
                charts/ · layout/ (sidebar, shell, PWA prompt) · upload/ · ui/
  contexts/     Auth · Settings · Library (central store) · Upload (queue) · Toast
  hooks/        annotations · activity · online state · document title
  lib/          supabase client · storage (signed URLs, TUS) · pdf · offline (IndexedDB)
                sync (progress & activity) · backup · books · images · format · types
  pages/        Home · Library · Book details · Reader · Collections
                Statistics · Settings · Profile · auth/
supabase/
  migrations/   schema, RLS, functions, buckets, storage policies
  optional/     single-user lock
```
