<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## App structure
- The app is a faithful port of the user's original single-file HTML app: markup in `src/lib/shein-markup.html`, styles in `src/shein.css`, logic in `public/shein-app.js` (plain script, global functions called by inline `onclick`). Why: the user asked for an exact copy; edit these files in place instead of rewriting into React components.
- `src/styles.css` imports Tailwind without preflight. Why: the original stylesheet relies on browser default styles.
- `src/routes/_authenticated/index.tsx` (the app, at `/`) loads the account's data, then starts the script with `window.initSheinApp(state)`. Why: the script reads elements by id and must run after the markup and the data exist. There is no `src/routes/index.tsx`: the app has no public page.

## Accounts and data
- Sign-in is Lovable Cloud email + password; `/auth` and `/reset-password` are the only public routes. Everything else lives under `src/routes/_authenticated/` (client-only gate in `route.tsx`, which also shows the waiting-for-approval screen instead of the page).
- App access is decided by `public.is_approved()`: an approved account, or a pending one inside the trial window counted from `profiles.trial_started_at`. `start_account_trial()` sets that once, on the database clock, and returns the database time; the client counts down from it with `performance.now()`. Why: the trial must survive clock changes, cleared storage and other devices.
- Account approval lives in `public.profiles.status` (pending / approved / suspended), keyed by user, never by device. It changes only through the `set_account_status` and `request_account_approval` database functions; the table has no write policy. Why: a merchant must not be able to approve herself.
- The admin is whoever has `admin` in `public.user_roles`. Check it with `has_role`; never compare emails in app code or in the database, and never grant a role in the signup trigger. Why: sign-up does not verify the email address, so an email proves nothing.
- Sign-up signs the new account in at once, with no confirmation email, and the signup trigger records the approval request for the master. Why: the user asked for it; access is still limited by `is_approved()`.
- Merchant data is one row per order / shipment (`data` jsonb, the script's own object) plus one `user_settings` row; every policy requires `user_id = auth.uid()` and `is_approved()`. Images go to the private `merchant-images` bucket under `<user id>/`, and rows store them as `sb:<path>`.
- `src/lib/cloud-sync.ts` is the only code that reads or writes merchant data. The script calls `window.sheinCloud.save(state)` from `saveState()`; only changed rows are written, and other devices pick changes up by polling. Why: two phones on one account must not overwrite each other's new orders.
- Only the light/dark choice stays in the browser's storage. Why: merchants share devices, and data kept on the device would leak between accounts.
- Image retention uses storage upload timestamps, database write sanitization, and an authenticated hourly cleanup route using the Storage API; cloud-sync filters expired references on reads. Why: expiry must work without an open phone and stale devices must not restore deleted attachments.
- The master's notes about accounts live in `public.account_notes` (one row per account, admin-only policy, cascades with the profile), never as a column on `profiles`. Why: a merchant can read her own profile row and must not see the note.
- Storage monitoring runs only on the server (`src/lib/storage-monitor.server.ts`, called by the admin-checked server function and the hourly `/api/public/jobs/storage-check` route); the usage and alert-recording database functions are service-role only, and the settings and alert tables are admin-only. Why: merchants must not read storage figures, and repeat alerts are blocked in the database.
- Deleting an account goes only through the `deleteAccount` server function (`src/lib/account.functions.ts`), which checks `has_role` for the caller and removes the merchant's rows and images before the sign-in itself. Why: orders, shipments, settings and images have no foreign key to the user, so they would outlive the account.
