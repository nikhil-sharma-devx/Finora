# Finora

An offline-first expense tracker for Android, built with Expo (SDK 58), Expo Router, SQLite and Supabase.

## Features
All features are free for now (`BILLING_ENABLED = false` in `src/features/pro/use-is-pro.ts`); paid Pro is planned for a later release.

**Accounts and credit cards**
- Bank accounts, credit cards, cash and wallets, with live balances and net worth
- Transfers between accounts (ATM withdrawals, card bill payments) that are not counted as spending
- Credit cards: bill generation date, due date, credit limit and available credit, bill amount (calculated or entered
  from the bank statement, with minimum due), "Mark as paid" from any account, paid / partly paid / overdue status,
  bill history, and reminders 3 days before and on the due date
- Statement import into a chosen account; card payments and ATM withdrawals in statements become transfers

**Core**
- Onboarding, app lock (fingerprint / face / PIN), light and dark themes
- Add, edit and delete (with undo) expenses, income and transfers; your own categories with icons and colours
- Search and filter by text, type, account and category
- Monthly summary: net, spent, earned, spending by category
- CSV export of all transactions; currency setting; light and dark mode
- Works fully offline, no account needed

**Sync, import, budgets, reports**
- Statement import: CSV / XLS / XLSX from SBI, HDFC, ICICI, Axis, Kotak, Paytm and most other banks, parsed on the phone.
  Unknown layouts can be detected with Gemini (only the first 25 rows, masked, are sent; see below).
- Cloud sync and backup across phones (Supabase), with sign-in by Google, email + password, or email code
- Monthly budgets per category or overall, with alerts at 80% and 100%
- Yearly reports: month-by-month income vs spending, savings rate, category breakdown

## Develop
```bash
npm install
npx expo start          # press "a" for an Android emulator, or scan the QR code with Expo Go
npm test                # unit tests: parsers, money, dates, budgets, sync engine
npm run typecheck
npx expo lint
```

## One-time backend setup (Supabase)
Run these from this folder. The CLI steps need your Supabase login.

1. `npx supabase login`
2. `npx supabase link --project-ref ltzwztxwaijcyzrglrsc` (asks for the database password)
3. `npx supabase db push`: creates the `categories`, `transactions` and `budgets` tables with row-level security
4. `npx supabase secrets set --env-file supabase/functions/.env.local`: uploads the Gemini key (file is git-ignored)
5. `npx supabase functions deploy map-statement` and `npx supabase functions deploy delete-account`

Then in the Supabase dashboard:

6. **Authentication → URL Configuration → Redirect URLs**: add `finora://**` and, for testing in Expo Go, `exp://**`
7. **Authentication → Sign In / Providers → Google**: enable it with your Google OAuth **Web** client ID and client secret.
   In Google Cloud Console, that client's *Authorized redirect URIs* must include
   `https://ltzwztxwaijcyzrglrsc.supabase.co/auth/v1/callback`.
8. **Authentication → Emails → SMTP Settings**: host `smtp.gmail.com`, port `587`, your Gmail address and its app password.
9. **Authentication → Emails → Templates → Magic Link**: include `{{ .Token }}` so emails contain a 6-digit code,
   e.g. `Your Finora sign-in code is {{ .Token }}`.

## Where secrets live
| Value | Location |
|---|---|
| Supabase URL, publishable key | `.env` (public by design, committed, shipped in the app) |
| Gemini API key | `supabase/functions/.env.local` → Supabase Edge Function secret (never in the app) |
| SMTP password, Google client secret | Supabase dashboard only |
| Supabase secret key | Not used by this codebase; Edge Functions receive it automatically |

## Publishing
See `store/PLAY_STORE.md` for the store listing, Data safety answers and release checklist, `store/site/` for the
privacy policy and account-deletion pages, and `store/*.png` for the icon and feature graphic.

## Build an installable APK
```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```
`production` builds the `.aab` for the Play Store.

## How sync works
Every local write marks the row `dirty`. A sync pushes dirty rows, then pulls rows whose server timestamp is newer than
the last pull. Conflicts are resolved by the most recent edit (`updated_at`), enforced on the server by a trigger and on
the phone during pull. Deletes are soft (`deleted_at`). Imported statement lines have ids derived from the line itself,
so importing the same statement on two phones does not create duplicates. Guest data is moved into the first account
that signs in; signing out removes the data from the phone.

## Architecture
- `src/app/`: screens (Expo Router). Screens compose UI and call feature hooks; they hold no SQL.
- `src/ui/`: the design system. Tokens (`theme.ts`: colour, type, spacing, elevation, light/dark), the icon set (`icon.tsx`,
  individually imported icons), and components (`primitives.tsx`, `sheet.tsx`, `toast.tsx`, `donut.tsx`, `date-field.tsx`).
- `src/components/`: finance-specific composites built on `ui/` (transaction row, pickers, badges).
- `src/domain/`: pure business rules with no I/O (money, dates, card billing cycles, budgets, net worth).
- `src/db/`: SQLite migrations and repositories. Every write marks rows dirty and emits a change event.
- `src/lib/use-live-query.ts`: the single data-loading pattern. It reloads on focus and on any data change, and drops stale results.
- `src/sync/`: two-way cloud sync (push dirty rows, pull by server timestamp, last-write-wins).
- `src/import/`: statement readers, parsers, import planning (transfers, dedupe) and the AI column-mapping fallback.
- `src/features/`: app-level providers and flows (auth, settings, app lock, notifications, export, Pro).
- `supabase/`: database migrations (row-level security) and Edge Functions.

**Balances** are anchored: an account's balance is "as of" a date. Transactions on or before it are already included
(except ones added by hand later that day), and earlier balances are worked out backwards. So importing old statements
never double counts.

## Project layout
- `src/app/` – screens (Expo Router)
- `src/domain/` – money, dates, categories, budgets (pure logic)
- `src/import/` – statement readers, parsers, AI-mapping fallback
- `src/db/` – SQLite migrations and queries
- `src/sync/` – sync engine and provider
- `src/features/` – auth, settings, export, budgets alerts, notifications, Pro
- `supabase/` – database migration and Edge Functions (`map-statement`, `delete-account`)
