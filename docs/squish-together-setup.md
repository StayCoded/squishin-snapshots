# Squish Together — setup and testing

Squishin Snapshots stays on GitHub Pages. Supabase is the small backend for
two-person rooms; the solo booth remains local and works without Supabase.
This is a hobby-project beta, not a public production rollout.

## 1. Prepare your Supabase project

1. Open https://supabase.com/dashboard and select the project you created.
2. In the **Connect** panel, choose the React framework. Copy the project URL
   (`https://…supabase.co`) and the **publishable** key (`sb_publishable_…`).
   Do not put the database password, secret key, or service-role key into
   GitHub, a browser build, or the chat. The publishable key is not a secret;
   access is enforced by the database.
3. Open **SQL Editor → New query**. Open the repository file
   [supabase/01-together.sql](../supabase/01-together.sql), copy its entire
   contents into the editor, and click **Run**. It creates a private schema
   and membership-checked functions, not public photo tables. **If you already ran the older version, rerun the complete updated 01 file before enabling the updated frontend.** It upgrades the room schema and RPC signatures in place. Keep the beta disabled during migration because the older frontend is not compatible with the new RPCs.
4. Open another new SQL query and run the entire
   [supabase/02-cleanup.sql](../supabase/02-cleanup.sql) file. If the pg_cron
   extension needs enabling, use **Integrations → Cron** (or Database →
   Extensions → pg_cron) in the Supabase dashboard, then rerun this file.
   In the Cron dashboard, confirm `squish-expire-rooms` is active and has a
   successful job execution. Do not enable the app until this works.
5. Under Authentication settings, turn on **Anonymous sign-ins**. Keep
   the default authentication rate limits. The app creates a guest identity
   only when a visitor creates/joins a room, not in solo mode.
6. For unrestricted public use, configure CAPTCHA first (see the section below).
   Do not use this beta for sensitive or irreplaceable photos.

## 2. Connect the repository

1. Go to [repository Actions variables](https://github.com/StayCoded/squishin-snapshots/settings/variables/actions).
2. On the **Variables** tab, create the following repository variables:

   | Name | Value |
   |---|---|
   | VITE_SUPABASE_URL | Project URL from Connect |
   | VITE_SUPABASE_PUBLISHABLE_KEY | Publishable key from Connect |
   | VITE_TOGETHER_ENABLED | true (only after completing the database setup and confirming cleanup) |
   | VITE_TURNSTILE_SITE_KEY | Optional public Cloudflare Turnstile site key for CAPTCHA |

   Leave the enable flag unset or false if you are not ready. All Vite variables
   are embedded in the public browser build; never put secret keys here.
3. Review and merge the PR into main. GitHub Actions builds, tests and publishes
   the site. Changing a variable does not automatically rebuild Pages; use
   **Actions → Deploy to GitHub Pages → Run workflow → main** if the code has
   already been merged.
4. Open https://staycoded.github.io/squishin-snapshots/ and choose
   **Squish Together**. If it says the backend is not configured, check that
   the variables were spelled correctly and the build ran after they were set.

## 3. Local development

From the repository directory (after checking out the multiplayer branch):

```sh
npm ci
cp .env.example .env.local
```

Edit `.env.local` in your editor and fill in the three values above. Use the
publishable key only, and never commit this file. Then run:

```sh
npm test
npm run typecheck
npm run dev
```

Open the localhost URL printed in your terminal. Use a normal browser window
and a separate incognito window (or two separate browser profiles) to emulate
two people. Two regular tabs may share the same guest identity. Real devices
should use the deployed HTTPS site for camera permissions.

### Without a Supabase project

To try it on one computer without an account or an `.env.local` file, run:

```sh
npm run dev:together
```

Create a room in a normal window, then open the invite link in an incognito
window. Keep both windows visible side by side. The rooms use the real SQL from
`supabase/01-together.sql` in a temporary local database, but guest sign-in is
simulated and the scheduled cleanup does not run. Ctrl+C clears everything.
Separate devices still need Supabase. The script is
[tests/squish-local.ts](../tests/squish-local.ts).

## 4. Take the first shared strip

1. Person A creates a private room and copies the generated invite link.
2. Person B opens the invitation on their own device and explicitly clicks Join.
3. The host chooses a 2-photo Duo, 4-photo Alternating or 4-photo Side-by-side
   layout and a matching frame. Changing the shared design resets both Ready
   selections. Illustrated frames are offered only for matching 4-photo layouts.
4. Each participant adjusts their own camera filter, sticker and date preferences.
5. Both press Ready (consenting to upload their captured photos). The host
   presses Start countdown. A seven-second lead and server timestamps keep the
   cameras approximately in sync, with a second capture five seconds later in
   four-photo mode. Keep the tab visible and camera enabled throughout.
6. Both receive the completed strip. Download it before closing the room or
   choosing **Take another strip** (host only). Taking another clears the
   temporary shared photos, retains the invite and requires both Ready again.
   Closing deletes the temporary shared photos for both users; already saved
   files and snapshots in either browser's local gallery are unaffected.

Try all three layouts and different filters/stickers. Also test with a third
browser: it must not be able to join a filled room or fetch its photos.

## 5. CAPTCHA before opening to everyone

Supabase recommends CAPTCHA for anonymous sign-ins. A public browser app cannot
keep an anonymous-auth endpoint secret. For an unrestricted public release:

- Create a Cloudflare Turnstile widget for your GitHub Pages hostname at
  https://dash.cloudflare.com (optionally also configure local development).
- Set its **secret** only in Supabase's Authentication → Bot and Abuse
  Protection → CAPTCHA settings. Select Cloudflare Turnstile.
- Set the **site key** as `VITE_TURNSTILE_SITE_KEY` in GitHub Actions variables
  and optionally in .env.local. Trigger a new Pages build.
- Test a new browser session, successful verification and rejected invalid
  verification. The site key is public; the CAPTCHA secret is not.

Supabase guide: https://supabase.com/docs/guides/auth/auth-captcha

## Technical notes and beta limits

- This MVP does not stream live video between devices. Only JPEG snapshots
  taken after explicit Ready are exchanged; both final strips are rendered locally.
- Invitations use a high-entropy UUID in a URL fragment, and the first guest
  reserves the second seat. All room and photo RPCs verify the signed-in
  guest's ID. The private schema has no direct browser table grants.
- Photos are small JPEGs capped at 320,000 characters each in a private database
  table, not public object-storage URLs. The server accepts at most two
  captures per person, enforces a two-minute start/upload window, and expires
  unjoined rooms after 15 minutes, joined waiting rooms after one hour, and
  finished, failed or timed-out rooms within one hour of the session ending.
  A ten-minute Cron job deletes expired data physically.
  The server denies reads immediately at expiry; backup/log retention is a
  separate provider setting. Anonymous identities are retained by Supabase;
  review its cleanup guidance before a wider launch.
- Creation is limited to ten rooms per anonymous identity per ten minutes and
  100 simultaneous unexpired rooms project-wide. These are hobby beta safeguards,
  not a complete production abuse-prevention system; use CAPTCHA for public use.
- State polling is deliberately simple (about once per second while in a room);
  server clock estimates make capture approximate rather than frame-perfect.
  Interrupted captures are reported to the partner and the host can retry in
  the same room with fresh Ready consent. This does not provide live video or
  saved-room recovery after a reload. Illustrated shared captures use the
  individual opening and safe area for each person.
- Run `npm test` for PostgreSQL access-control, consent, upload and expiry
  regression tests using PGlite. The hosted Supabase instance and its Cron job
  still need a real two-device smoke test after setup. Monitor database size
  and free-plan quotas; if needed, later migrate snapshots to private object
  storage and replace polling with realtime messages without moving the website.
