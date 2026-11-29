# Development guide

## Prerequisites

- Node.js and npm (the repo uses `package-lock.json`; don't mix in yarn or pnpm)
- A Supabase project
- Optional: Expo Go on a phone, Xcode or Android Studio simulators, or an Expo account for EAS builds

## First-time setup

```bash
npm install
cp .env.example .env.local
```

Edit `.env.local`:

| Variable                                | Required | Purpose                                                                 |
| --------------------------------------- | -------- | ----------------------------------------------------------------------- |
| `EXPO_PUBLIC_SUPABASE_URL`              | Yes      | Project URL                                                             |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | Yes      | **Publishable** key only, never a secret or `service_role` key          |
| `SUPABASE_DB_URL`                       | No       | Lets `npm run sql` / `npm run seed` run SQL. Use the **Session pooler** URI (the direct host is IPv6-only). Never commit or print it |

`.env.local` is git-ignored. Variables prefixed `EXPO_PUBLIC_` are bundled into the app, so
`SUPABASE_DB_URL` deliberately has no prefix. Restart the dev server (`npx expo start --clear`)
after changing env or dependencies.

### Create the database

Apply the migrations in order with `npm run sql -- <file>` (or paste them into the Supabase SQL
Editor):

| Migration                       | Adds                                              |
| ------------------------------- | ------------------------------------------------- |
| `0001_profiles.sql`             | `profiles` table and RLS                          |
| `0002_trips.sql`                | `trips` (offers and requests), `seat_requests`    |
| `0003_pickup_timing.sql`        | Pickup spots, notice and extra-time safeguards    |
| `0004_routed_timing.sql`        | Lenient `request_seat()` backstop                 |
| `0005_cancelled_rides.sql`      | `cancelled_at` for rides that had requests        |
| `0006_unitec_email_signup.sql`  | Who may join: allowed domains, listed testers, `open_signup` switch, "Before User Created" auth hook |
| `0007_admin.sql`                | Admins, bans, reports (complaints) and an audit log |

```bash
npm run sql -- supabase/migrations/0001_profiles.sql
# …repeat for 0002–0007
```

After `0006`, turn the hook on in the Supabase dashboard: **Authentication → Hooks → Add hook →
"Before User Created" → Postgres → `public.hook_before_user_created`**. While `open_signup` is
true anyone can join (testing). At launch run
`update public.signup_settings set open_signup = false;` so only Unitec emails (and listed testers)
can.

### Sign-in modes

Sign-in is by emailed 6-digit code, but Supabase only sends codes through custom SMTP. Until that's
set up, set `EXPO_PUBLIC_PASSWORD_SIGN_IN=true` (in `.env.local`, and already in `eas.json`'s
`preview` profile) to show an email + password form instead. Forgot a test password:
`npm run set-password`. For the launch email setup see
[Launch sign-in emails](launch-sign-in-emails.md).

### Admin dashboard

A separate website in `admin/` for users, bans, complaints and the activity log. Run it with
`npm run admin` (http://localhost:5174) and build it with `npm run admin:build`. Admins must be in
`public.admins` and confirm with an authenticator-app code. Add one with:

```sql
insert into public.admins (user_id, note)
select id, 'why they are an admin' from auth.users where email = 'person@example.com';
```

The site only ever uses the publishable key; every admin read and change goes through an
`admin_*` database function that checks the caller and writes to the activity log. See
[admin/README.md](../admin/README.md).

### Demo data

```bash
npm run seed
```

This runs `supabase/seed/test_rides.sql` (fake `@uniwaka.test` members with rides and lift
requests relative to *now*) then `supabase/seed/my_trips.sql` (gives the most recently signed-in
real account its own trips). Notes:

- Seeded rides expire after a few days. Re-run when riders see nothing.
- Re-running `test_rides.sql` removes the parts of `my_trips.sql` that involve test members, so
  run `my_trips.sql` again afterwards. `npm run seed` does both in order.
- `my_trips.sql` needs migration `0003`.

## Running the app

```bash
npx expo start
```

Press `i` (iOS simulator), `a` (Android), `w` (web), or scan the QR code in Expo Go. For Expo Go
on a phone, run `npx expo login` on the computer with the same account.

In dev builds, Home has a **🧪 Set test location** link that overrides your GPS with a map-picked
point (the app otherwise uses your location if you're in NZ, else the campus).

## Quality checks

There's no test runner. Before finishing any change:

```bash
npm run typecheck
npm run lint
npm run doctor
npx expo export --platform web --output-dir <tmp>   # smoke test: every route bundles
```

Three doctor checks (`expo-cli`, `@unimodules/*`, `react-native-vector-icons`) crash on
`npm explain` lookups for packages that aren't installed. That's expected noise.

Lint includes React hooks purity rules, so don't call `Date.now()` during render. Use the ticking
`now` from `useRides()`.

## Code style

No Prettier config; match the existing style (single quotes, 100 columns, `bracketSameLine`):

```bash
npx prettier --single-quote --print-width 100 --bracket-same-line --write <files>
```

Other conventions:

- **UI copy:** NZ English ("neighbour", "centre") and `en-NZ` dates.
- **Colours:** use `useTheme()` and `Colors` in `src/constants/theme.ts`. Add every new token to
  both light and dark. Green means driving, blue means riding.
- **Platform splits:** a `.web.tsx` file must never import a native-only package, and shared code
  must never import `react-native-maps`.
- **Expo packages:** add with `npx expo install <package>` so versions match the SDK.
- **Screen budget:** seven or fewer. It's at the limit; adding a screen means merging or cutting one.

## Git workflow

- Work on a feature branch, not `main`.
- Commit related changes together.
- Check for secrets before committing.

## Changing the database

1. Add the next numbered file in `supabase/migrations/` (e.g. `0008_….sql`).
2. Apply it: `npm run sql -- supabase/migrations/0008_….sql`.
3. Update `TRIP_SELECT` and the `TripRow` type in `src/store/rides.tsx`.
4. If it's a new write path, prefer a `security definer` function that checks the caller over a
   broad RLS policy. See [Architecture](architecture.md#security-model).

## Building an Android APK (no computer needed to test)

```bash
npx eas-cli@latest build -p android --profile preview
```

Cloud builds can't read `.env.local`, so set these in the EAS **preview** environment:

```bash
eas env:set   # EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, GOOGLE_MAPS_ANDROID_API_KEY
```

Never put `SUPABASE_DB_URL` there. `app.config.js` adds the `react-native-maps` plugin with the
Android Maps key only when it's set, so Expo Go and local dev don't need one. Rebuild only for
native changes (packages, permissions, plugins, icons).

## Before launch

These free services are fair-use only and are marked for replacement:

| Today                                   | Replace with                                           | Where to change                  |
| --------------------------------------- | ------------------------------------------------------ | -------------------------------- |
| OSRM public server (drive times, paths) | Google Routes API behind a Supabase Edge Function      | `src/utils/routing.ts`           |
| OpenStreetMap public tiles              | A tile provider                                        | `TILE_URL` in `rides-map.types.ts` |
| Photon geocoder (spot search)           | A paid or self-hosted geocoder                         | `src/utils/place-search.ts`      |

## Troubleshooting

| Symptom                                    | Fix                                                         |
| ------------------------------------------ | ----------------------------------------------------------- |
| Sign-in says "Supabase isn't configured"   | Fill `.env.local`, then `npx expo start --clear`            |
| Riders see no rides                        | Seeded dates expired. Run `npm run seed`                    |
| `npm run sql` can't connect                | Use the Session pooler URI, not `db.<ref>.supabase.co`      |
| Leaflet CSS "local resources" export warnings | Expected. They're for icons the map doesn't use          |
| Web server render crashes on storage       | `localStorage` is undefined on the server; guard for it     |
| Forgot a test account's password           | `npm run set-password -- <email>` (type the new one privately) |
| Admin site says "Admins only"              | Add the account to `public.admins`, then finish the authenticator-app step |
| Signing up with any email is refused       | `open_signup` is false; set it back to true while testing    |
