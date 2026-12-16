# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project

**Uniwaka** is a non-profit community carpooling demo app for **New Zealand**. Every trip goes **to or from Unitec** (Mt Albert campus; see `CAMPUS` in [src/data/campus.ts](src/data/campus.ts)). Rides are always free: there are no payments, fares or chip-ins, and the UI copy says so.

It uses Expo SDK 58, Expo Router, React 19 and the React Compiler, and runs on iOS, Android and web.

UI copy rules:
- Use NZ English ("neighbour", "centre") and `en-NZ` date formatting.
- Sample data uses real Auckland places around Unitec, with coordinates.

## Commands

The project uses npm (`package-lock.json`).

```bash
npx expo start            # dev server; add --clear after changing .env.local or dependencies
npm run typecheck         # tsc --noEmit
npm run lint              # expo lint (includes react-hooks purity / static-components rules)
npm run doctor            # expo-doctor
npx expo export --platform web --output-dir <tmp>   # smoke test that every route bundles
npm run seed              # refresh the demo data (needs SUPABASE_DB_URL; see below)
npm run sql -- <file.sql> # run any SQL file, e.g. a new migration, against the database
npm run set-password -- <email>  # set an account's password (typed privately; needs a terminal)
npm run admin             # admin dashboard (admin/) at http://localhost:5174
```

- There is no test runner. Run typecheck, lint and doctor before calling a task done. Three doctor checks crash on `npm explain` lookups for packages that aren't installed (`expo-cli`, `@unimodules/*`, `react-native-vector-icons`); that's expected noise, not a real failure.
- There is no Prettier config. Match the existing style: single quotes, 100-column lines, `bracketSameLine`. For example: `npx prettier --single-quote --print-width 100 --bracket-same-line --write <files>`.
- Supabase config lives in `.env.local`, which is gitignored; see `.env.example`. Restart the dev server after changing it.
- `.env.local` may also hold `SUPABASE_DB_URL` (not prefixed `EXPO_PUBLIC_`, so it never reaches the app). [scripts/run-sql.mjs](scripts/run-sql.mjs) (behind `npm run seed` / `npm run sql`) uses it to run migrations and seeds instead of the SQL Editor. Use the **Session pooler** URI: the direct `db.<ref>.supabase.co` host is IPv6-only. Never print it.
- To test in Expo Go on a phone that is signed in to Expo Go, run `npx expo login` on the computer with the same account. Over USB: `adb reverse tcp:8081 tcp:8081`, then open `exp://127.0.0.1:8081` in Expo Go. Expo Go for SDK 58 has no expo-sqlite, so [install-storage.ts](src/lib/install-storage.ts) falls back to an in-memory `localStorage` there (sign-in lasts until a full reload).
- **Android APK for testing without a computer:** `npx eas-cli@latest build -p android --profile preview` (cloud build; `eas.json`'s `preview` profile makes an installable APK and uses the EAS **preview** environment). Cloud builds can't see `.env.local`, so set `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `GOOGLE_MAPS_ANDROID_API_KEY` in that environment with `eas env:set` (never `SUPABASE_DB_URL`). [app.config.js](app.config.js) adds the `react-native-maps` plugin with the Android Maps key only when it's set, so Expo Go and local dev don't need one. Rebuild only for native changes (packages, permissions, plugins, icons); a JS change also needs a new APK, since there are no OTA updates yet. Builds take about 15 minutes; `npx eas-cli@latest build:view <id>` shows status and `--json` gives `artifacts.buildUrl`.
- **R8 shrinking is off on purpose:** the SDK 58 template minifies release builds by default, and R8 stripped WorkManager's Room `WorkDatabase` (pulled in by react-native-maps), so the APK closed on launch. The `expo-build-properties` plugin in app.json sets `enableMinifyInReleaseBuilds` / `enableShrinkResourcesInReleaseBuilds` to false; don't remove it.
- **Testing on a USB-connected Android phone:** `adb` (brew `android-platform-tools`, USB debugging on): `adb install -r <apk>`, launch with `adb shell monkey -p nz.uniwaka.app -c android.intent.category.LAUNCHER 1`, `adb exec-out screencap -p > shot.png` to see the screen, `adb shell input tap X Y` (screen pixels), and `adb logcat -b crash -d` for crashes. Check `adb shell dumpsys package nz.uniwaka.app | grep lastUpdateTime` to confirm an install really happened.
- **Branches:** `main` is production and is protected: changes reach it only through a pull request (even for the repo owner), and only from `dev` once it's tested. `dev` is the shared testing and development branch. Start every feature branch from `dev`, open its PR into `dev` (not `main`), and release by opening one PR from `dev` into `main`. Never push straight to `main`. Commit related changes together. The repo is **public**: scan for secrets before committing (`.env.local` is git-ignored), never put a real key, database URL or personal data in a file, a commit message or a PR, and don't add a `LICENSE` without asking (the code is all rights reserved for now). Right now `dev` and `main` share one Supabase project; a separate dev project and EAS build environment are a planned next step.

## Architecture

### Routing and auth gating

[src/app/_layout.tsx](src/app/_layout.tsx) uses three `Stack.Protected` groups, driven by `useAuth()`:
- no session → `sign-in`
- session but no profile row → `onboarding`
- session and profile → `(tabs)` (Home / Trips / Profile), `ride/[id]`, and `offer`

`offer` is a modal. It takes `mode=need`, `direction`, and prefill params used by "Post again" (`place`, `lat`/`lng` for the exact spot, `time`, `seats`, `weekly`).

Full-screen pickers (the map spot picker, the test-location picker) are React Native `Modal`s inside a screen, not routes, to stay within the screen budget (see Product guardrails).

The layout shows a spinner while the stored session loads. Screens never navigate after sign-in or onboarding: they update state, and the guards switch routes.

### Trip model

Rides and lift requests (`needs`) share `Trip`: a `direction` (`toCampus` / `fromCampus`) plus one `place`/`spot`, which is the non-campus end. Use `routeOf()`, `meetingPoint()` and `endpoints()` from `data/campus.ts`; never hard-code from/to. A trip's time (`departAt` / `depart_at`) is always the time **at Unitec**: arrival for `toCampus`, leaving time for `fromCampus`. Display it with `formatTripTime()` ("Arrive 8:30 am" / "Leave 4:30 pm"). The profile's `routeTo` column is always the campus for now.

### App-wide mode

[src/store/mode.ts](src/store/mode.ts) (`useMode`) holds **Rider / Driver**, remembered on the device (`localStorage`, read after load on web so server rendering stays `'riding'`). The switch is one component, `ModeSwitch` ([src/components/mode-switch.tsx](src/components/mode-switch.tsx)), at the same top-left spot on Home, Trips and Profile (`Screen`'s `modeSwitch` prop; Home uses the same `useTopInset()`), so it never moves between tabs; Trips (only that mode's trips; the Requests tab is Driver-only; "+ Offer" / "+ Ask"; a "Switch to …" line) and the offer form (opens as offer or lift request; no toggle of its own) follow it. Explicit `mode=need|offer` links override it. Kept shared on purpose: the bell notifications, the weekly goal, Profile and ride detail. Waiting requests and unread chat messages are counted in one place only: the app-wide bell `NotificationsButton` (a screen can hide it while a card covers its corner with `useHideBell()`, as Home does) ([src/components/notifications.tsx](src/components/notifications.tsx)), rendered once in the tabs layout so it floats bottom-right on every tab. It opens a bottom sheet over the current page with three plain sections: New messages (tap opens that chat), Asking to ride with you (`RequestCard`s), and Your seat requests (each with a status label: Accepted / Waiting / No answer / Cancelled). The switch never shows a count.

### Two stores, both React context

**[src/store/auth.tsx](src/store/auth.tsx)** (`useAuth`)
- Holds the Supabase session and the user's `profiles` row.
- Maps the row's snake_case columns to the camelCase `Profile` type.
- `saveProfile()` upserts the row, so it serves both onboarding and the Profile page's inline **Edit** form (name, neighbourhood, usual pickup spot; email is the sign-in and isn't editable). The edit form is part of the Profile screen, not a separate route.

**[src/store/rides.tsx](src/store/rides.tsx)** (`useRides`)
- Rides and needs live in Supabase. Schema: [supabase/migrations/](supabase/migrations/) `0001` profiles, `0002` trips and seat requests, `0003` pickup spots and timing safeguards, `0004` the lenient `request_seat` backstop, `0005` cancelled rides, `0006` the Unitec-email signup hook, `0007` admins, bans, reports and the audit log, `0008` ride chat, `0009` live trips, `0011` `trips.finished_at`, `0010` the exact pin of each profile's usual spot (`route_from_lat/lng`; use `usualCoord()` / `usualSpot()`, never look the name up in `PLACES` alone). Apply a new one with `npm run sql -- supabase/migrations/<file>`.
  - `trips` holds both kinds: `kind = 'offer'` is a ride and `kind = 'request'` is a need. A request becomes `status = 'matched'` once a driver offers a lift.
  - `seat_requests` links riders to offers.
- Loading: one embedded query fetches trips from the last 30 days and upcoming, with the owner's and riders' `profiles`. A Realtime subscription on both tables triggers a debounced refetch.
- **Your id:** when rows are mapped, the signed-in user's UUID becomes the constant `ME` (`'me'`). Selectors and screens compare against `ME`; never compare against the Supabase id in the UI.
- **Writes:**
  - Simple writes go through RLS: insert or delete your own trips; withdraw or decline seats.
  - Everything else is a `security definer` function that checks the caller: `request_seat` (there's no INSERT policy on `seat_requests`), `accept_seat_request`, `thank_driver`, `offer_lift`. There is deliberately no UPDATE policy on `seat_requests`, so a rider can't accept their own request.
  - Actions are async. They report errors with `notify()`, refetch, and the create actions return the new id (or `null`).
- Exposes a ticking `now`. Use it instead of `Date.now()` during render, because the lint purity rule rejects `Date.now()` there.
- Exposes `location`: the device position when it's inside NZ, otherwise the campus, with a `fallback` reason. In dev builds (`__DEV__`) a map-picked **test location** (Home's "Set test location" link) overrides it, including in `currentPosition()` and `myPickup()`; `location.test` is set then.
- Weekly repeating rides are stored once. The Trips week strip only *shows* them on later weeks; nothing creates the later rides yet.
- Exposes `members` / `memberName()` for profiles seen in the loaded trips. `ridesGiven` is counted from loaded offers. There are no ratings.
- Pure selectors are exported from the same file (`isMyRide`, `myRequest`, `seatsLeft`, `iShared`, `onDriversWay`, …). Only accepted seat requests take a seat.
- Quick-pick places, distance and goal constants live in [src/data/places.ts](src/data/places.ts).
- **Schema changes:** add a new numbered migration and apply it with `npm run sql -- supabase/migrations/<file>`. Also update the `TRIP_SELECT` and `TripRow` types in the store.

### Chat

[src/store/chat.tsx](src/store/chat.tsx) (`useChat`, `ChatProvider` inside `RidesProvider`) and [src/components/chat.tsx](src/components/chat.tsx) (`ChatButton`, `ChatSheet`).
- One conversation per ride: the driver plus every **accepted** rider. Pending riders and everyone else can't read or write it. `canChat(ride)` in the app and `in_ride_chat()` in the database ([0008_chat.sql](supabase/migrations/0008_chat.sql)) apply the same rule; RLS also filters Realtime.
- `messages` has no update or delete policy (a record for reports); `block_banned()` covers inserts. `chat_reads` stores when each member last read each chat (the newest message's server time, so phone clocks don't matter), which drives the unread counts.
- The chat is a bottom-sheet `Modal`, not a route (screen budget). `ChatButton` ("Message …" with an unread badge) shows on ride detail and on Home's selected-ride card once accepted; the bell panel opens chats with new messages.

### Live trips

[src/store/live.tsx](src/store/live.tsx) (`useLive`, `LiveProvider` inside `ChatProvider`) and [src/components/trip-view.tsx](src/components/trip-view.tsx) (`tripDue`, `NavBanner`, `DriverTripSheet`, `RiderTripPill`, `RiderTripSheet`). There is no separate trip screen: the whole trip runs on Home, laid out like Uber / Lyft / Bolt.
- A trip is due from an hour before the driver must leave until an hour after arriving (`tripDue`). Then Driver Home shows that ride whatever the search (`dueRide` / `shownFilter`: its route, riders and a "Due now · Arrive …" row with **Start this trip** right under it) until the driver searches for something else, which leaves only the "Due now" row with **Show**, and ride detail has it too (it starts sharing, switches to Driver and goes to Home). An accepted rider's Home button shows their trip whenever it's due ("Ride with … · Arrive …", opening the ride page) and ride detail has **Follow … on Home**.
- In dev builds (Expo Go) with a test location set, `startTrip()` puts the car at the test location instead of following GPS (sent every 8 s), so trips can be tried and screenshotted without sharing the phone's real position.
- `startTrip()` shares the driver's position: `watchPositionAsync` (foreground only: positions stop while the app is closed or the phone locks; there's no background location) upserts the one `trip_live` row for the ride at most every 8 s, with `done_riders` ("… is in the car" / "Dropped off"). **End trip** deletes the row (the trip can be started again); **Finish trip** also sets the ride's `finished_at` (migration `0011`), so it's no longer due and counts as past (`isPast`). Sharing belongs to one sign-in, so signing out never leaves a trip looking shared.
- [0009_live_trips.sql](supabase/migrations/0009_live_trips.sql): the driver can write only while `can_share_trip()` (their offer, not cancelled, within 3 h of the time at Unitec); the driver and accepted riders read it (`in_ride_chat()`); Realtime streams it. A position older than 2 min (`STALE_MS`) shows as "last seen … ago".
- While a trip is active (driving: I'm sharing it; riding: its driver has started, fresh or paused), Home becomes the trip (`tripActive`): the map shows only that trip (`shownPins`, `shownRoute`: the car at its live position, its riders or my pickup, campus, and the route from the car through anyone not yet picked up, rounded to ~100 m so it isn't refetched every step); the mode switch, search and bell give way to the trip. Driver: a dark turn-by-turn `NavBanner` at the top (next turn large: arrow, distance, road; then the one after) and `DriverTripSheet` at the bottom (who's next with avatar, minutes, distance, place and street address; round Message and Navigate buttons; one big action, "Picked up …" / "Dropped off …" / "Finish trip", solid once within 150 m; End trip and Undo as small links). It keeps the screen awake. Rider: a `RiderTripPill` at the top (pickup time and place, or arrival once on board) and `RiderTripSheet` (big status: "… is 5 min away" / "… is here" / "On the way to Unitec", when to be at the spot, a pickup → Unitec progress line, the driver with , and a paused-position warning).
- Turn-by-turn steps come from OSRM `route` with `steps=true` (`fetchDirections()` in routing.ts), shared per start and target for a minute (`sharedDirections`) and refetched after moving ~200 m. No voice or rerouting: **Directions** hands off to Google / Apple Maps.
- `test_accounts.sql` adds a Test Driver ride arriving 90 minutes after each seed run, with no requests, so the whole flow runs between the demo accounts: Test Rider requests (requests stay open about an hour; a request past the cutoff drops out of bell and needs Accept anyway on ride detail), Test Driver accepts, starts the trip, and Test Rider follows.

### Pickup timing and driver safeguards

Drivers volunteer, so the app protects their time ([src/utils/timing.ts](src/utils/timing.ts)):
- Drive times are real road times from OSRM, the free OpenStreetMap routing server ([src/utils/routing.ts](src/utils/routing.ts)): batched `table` requests for times and `route` requests for the road path drawn on the map, cached, at most about one request a second, with the straight-line estimate until an answer arrives. Weekday rush hours (7–9:30 am, 3–6:30 pm) add 30%. There's no live traffic; for launch, swap routing.ts for the Google Routes API behind a Supabase Edge Function.
- Timing functions take the `routes` snapshot from `useRides()` as their first argument. A new snapshot arrives as more times are fetched, so memoised components recompute; never read the cache any other way.
- The time at Unitec is fixed. `planRide()` works backwards from it: each pickup adds its detour plus 2 min, stops in order of distance from the start. To Unitec the driver leaves earlier; from Unitec they get home later.
- The database can't call OSRM, so `request_seat()` keeps a lenient straight-line backstop ([0004_routed_timing.sql](supabase/migrations/0004_routed_timing.sql)): it only refuses requests that are clearly too late or too far. The precise checks are in the app.
- Each seat request stores the rider's `pickup_place/lat/lng` (pickup to Unitec, drop-off from Unitec).
- Each ride has `notice_min` (requests close that long before the driver must leave) and `max_extra_min` (total extra time for pickups). Drivers don't choose them: the offer form works them out (`autoNoticeMin` / `autoMaxExtraMin` in [offer.tsx](src/app/offer.tsx)): 30 min, or 9 pm the night before when leaving before 7:30 am; 10 min of extra time, or 15 when the direct drive is over 30 min.
- Riders can only request through the `request_seat()` function, which enforces seats, the extra-time limit and the cutoff; there's no insert policy on `seat_requests`. `offer_lift()` takes the driver's start spot.
- Requests past the cutoff drop out of the driver's inbox (`freshPending()`), but stay on ride detail with "Accept anyway".
- Cancelling: a ride with seat requests is marked `cancelled_at` (migration `0005`), not deleted, so its riders see "Cancelled by driver" and can remove it; a ride with no requests is deleted. Cancelled rides load only for riders who had asked (`mapRows`), never show on the map, never count as shared, and `request_seat` / `accept_seat_request` refuse them.
- Accepting is one tap with a 4-second Undo per rider (`acceptWithUndo` / `undoAccept` in the store keep one timer per seat request), on Home (the bell notifications panel, or tapping a waiting rider's pin in the Driver view), Trips → Requests and ride detail (`RequestCard`). There's no confirmation dialog.
- Matching also checks time (`timeFits()`): to Unitec the driver arrives at or up to 30 min before the rider's time; from Unitec they leave at or up to 30 min after.

### Matching is route-based, not radius-based

A rider and a driver match only when they go the same direction **and** the rider's spot is on the driver's way. This is `onDriversWay()`, built on `onTheWay()` in [src/utils/timing.ts](src/utils/timing.ts). "On the way" means the detour adds at most max(5 min, 25% of the drive) on real roads.

Home has a Rider / Driver switch:
- tapping any pin zooms the map in to street level (`FOCUS_WIDTH`, about 3 km across) with the pin centred in the map still visible between the cards (an exact area, no padding), instead of re-framing all pins, then opens its card; closing the card frames everything again. A driver's card in Rider view has the **Request a seat** button (or the waiting / Withdraw line, or Message once accepted), so riders don't need to open ride detail. Ride cards label the name as **Driver**.
- riders see drivers whose route passes their spot, on the map and as a list in the bottom card (soonest first, with pickup time and extra minutes). The search page sets the rider's spot (spot picker) and time ("Arrive by" / "Leave after", or Any time) without posting anything; otherwise the spot is their lift request, location or usual spot, and the time is their lift request's. With no matches, "Ask for a lift" opens the offer form prefilled with that spot and time (`at` param).
- drivers see riders along their own route, which is drawn as a dashed line: open **lift requests** (`needs`) that fit, plus the people on their own ride at their pickup spots (accepted ones outlined; ones waiting for an answer open their `RequestCard` when tapped, and the route previews through their pickup)

Detours use OSRM road times (see "Pickup timing" above). For launch, the plan is the Google Routes API (Route Matrix, traffic-aware) from a Supabase Edge Function; only routing.ts should need to change.

### Map

[src/components/rides-map.tsx](src/components/rides-map.tsx) has two platform files behind one props type in `rides-map.types.ts`. It takes `pins`, a `route` (a road path from `routes.line()` / `rideLine()`), `fitTo` points and `padding` to frame, plus optional draggable pins (`onPinDrag`) and `onMapPress` for the spot picker. Home measures its overlay cards and passes them as `padding` so pins never sit under a card.

- **Phones use their built-in base map** (Google Maps on Android with `GOOGLE_MAPS_ANDROID_API_KEY`, Apple Maps on iOS) through `react-native-maps` (works in Expo Go). OpenStreetMap's public tile server blocks app traffic ("Access blocked" tiles), so don't add a `UrlTile` with it. The Google / Apple logo sits at the bottom left; don't add `mapPadding` for it, because it stacks with `fitToCoordinates`' edge padding and pushes the pins up. The Google key is restricted to the Maps SDK for Android and the EAS signing certificate of `nz.uniwaka.app`.
- **Web** (`.web.tsx`) uses Leaflet with OpenStreetMap tiles (`TILE_URL` in `rides-map.types.ts`; fair use only, switch to a tile provider before launch). Leaflet is imported lazily because it needs `window`.
- Never import `react-native-maps` from shared code.
- `fitToCoordinates` edge padding is in points on both platforms: react-native-maps converts it to pixels on Android itself, so never multiply by `PixelRatio`.
- Pin kinds are `driver` (car icon), `rider` (raised hand), `campus` (graduation cap) and `me` (map pin), each a white Lucide icon on the pin's colour (`PIN_ICON`; the web map draws the same icons as SVG from [pin-svg.ts](src/components/pin-svg.ts), generated from Lucide). In Rider view, drivers leaving from the same spot (to 4 decimal places) share one pin with a `count` badge, id `spot:<lat>,<lng>`, so none hides under another; tapping it opens `RideList` with just those rides, and a ride picked from it goes back to that list.
- Pins sit at chosen pickup spots, never at anyone's live or home location.
- Leaflet CSS "local resources" warnings during export are expected: they're for icons the map doesn't use.

### Sign-in

[src/app/sign-in.tsx](src/app/sign-in.tsx) is one screen for both signing in and joining, with no passwords: enter your email, then the code it receives (`sendCode` / `verifyCode` in the auth store, i.e. `signInWithOtp` + `verifyOtp` with `type: 'email'`). The first code creates the account.
- **Who may join is decided on the server**, never in the app: the "Before User Created" auth hook `hook_before_user_created` ([0006_unitec_email_signup.sql](supabase/migrations/0006_unitec_email_signup.sql)) allows emails in `signup_allowed_domains` (`unitec.ac.nz`), or in `signup_testers`, or anyone while `signup_settings.open_signup` is true (the testing phase). The app shows the hook's refusal message as is. At launch: `update public.signup_settings set open_signup = false;` (no rebuild). The hook only runs for new accounts; existing ones can still sign in.
- **Testing mode:** Supabase only sends codes (not links) through custom SMTP, which isn't set up yet, so `EXPO_PUBLIC_PASSWORD_SIGN_IN=true` (in `.env.local` and eas.json's `preview` env) swaps the screen for a password Sign in / Create account form (`signInWithPassword` / `signUpWithPassword`). Leave it unset in production builds. The signup hook applies to both.
- Dashboard set-up (can't be done from SQL): enable the hook under Authentication → Hooks, and make the **Magic Link** email template show the code (`{{ .Token }}`). Supabase's built-in email sender only reaches the project's team members and a few emails an hour; other testers and launch need custom SMTP.

### Supabase

[src/lib/supabase.ts](src/lib/supabase.ts):
- Use the publishable key only. Row-level security in [supabase/migrations/](supabase/migrations/) protects the data. To check a policy, run a `do $$ … $$` block that sets `request.jwt.claims` (`sub`) and `role = authenticated` with `set_config`, then ends with `raise exception` holding the results: `npm run sql` prints it, and the exception rolls the test back.
- Test data: [supabase/seed/test_rides.sql](supabase/seed/test_rides.sql) adds fake members (`@uniwaka.test`, no password) with ride offers and lift requests relative to now. Run it with `npm run seed` (or in the SQL Editor); it's re-runnable and cleans up after itself. Its dates are relative to when it runs, so the rides expire after a few days: re-run it when riders see nothing. Then [supabase/seed/my_trips.sql](supabase/seed/my_trips.sql) (needs migration `0003`) gives the most recently signed-in real account its own past and upcoming trips, seat requests and a lift request (for the Trips tab and week strip). It also adds a few chat messages. `npm run seed` runs the seeds in the right order (re-running `test_rides.sql` on its own removes the parts of `my_trips.sql` that involve test members). [supabase/seed/test_accounts.sql](supabase/seed/test_accounts.sql) (last in `npm run seed`) keeps two permanent demo accounts you can sign in as, `demo-rider@uniwaka.demo` (Test Rider) and `demo-driver@uniwaka.demo` (Test Driver), and replaces their trips each run with clean ones (no seats, requests or messages between them, so the demo starts from nothing): Test Driver's ride arriving 90 minutes later, a ride home in 2 days, and Test Rider's lift request. It never touches the accounts once created, so passwords set with `npm run set-password -- <email>` survive re-seeding; `my_trips.sql` skips `@uniwaka.demo` accounts.
- With missing env vars, the client is built from placeholder values so the sign-in screen can show setup instructions instead of crashing. Check `supabaseConfigured`.
- Session storage is set up per platform via [src/lib/install-storage.ts](src/lib/install-storage.ts) and its `.web.ts` variant:
  - native uses `expo-sqlite/localStorage`
  - web uses the browser's own `localStorage`, because importing expo-sqlite on web fails to resolve its wasm
- `localStorage` is undefined during web server rendering (`"output": "server"` in app.json), so guard for it.

### UI conventions

- Shared building blocks live in [src/components/ui.tsx](src/components/ui.tsx), including `Segmented` (two-way switch) and `Badge` (red count).
- **Design language** (approved mock-ups: the "Uniwaka redesign" artifact): the clarity of a ride app with Uniwaka's own character. Map first with white rounded sheets rising over it; Uniwaka brand-blue pill buttons (`Button`, one main action per screen; secondary buttons are the light tint `primarySoft` with brand-blue text); tinted surfaces (`Field`, `IconCircle`, tiles); list `Row`s (avatar or icon, title, line under it, something on the right, hairline dividers) instead of grey boxes; sentence-case section labels. Every trip is drawn as the tinted **`Ribbon`** (spot ━ Unitec, with a swap button). Neighbourly wording: "Kia ora", "neighbours driving your way", "Ask … for a seat", "… said yes", "Yes, pick up …", "Say thanks"; seats as `SeatDots` (●○○) and a **Free** `Tag` on every ride; "+N min for them" keeps the driver's side visible.
- Home is deliberately minimal. Top: the **Rider | Driver** switch on the left and bell on the right. Bottom: the home sheet: "Kia ora, …", the trip `Ribbon` (tap: search page; swap button: flip direction), then a row: riders see "N neighbours driving your way" with their faces (tap: the list) or "No one driving your way yet" (Ask for a lift); drivers see their ride, requests to answer (tap: the request card), lift requests on their way, and **Offer a ride** / **Start trip**. Tapping the ribbon opens the **search page** ([filter-page.tsx](src/components/filter-page.tsx), a full-screen `Modal`, not a route): Direction, spot (spot picker), and day chips plus a time field. It edits a draft; nothing changes until **Apply**, whose label previews the result through Home's `matchFor(filter)` ("Show 5 rides", "Show my ride"); ‹ Back discards it. Each view keeps its own filters (`filters[role]`). Riders: spot = pickup, time = "Arrive by" / "Leave after", default Any time and the current location or usual spot; the rider's own lift request shows as a pin but never silently changes the search. Changing direction keeps the chosen day but moves the time to that direction's usual time (8:30 am / 4:30 pm). Drivers: the time picks which of their rides to show (closest that day), default Today; tapping the spot then moves that ride's start / end (`moveRide()`, refused once a rider has a seat); with no ride then, the spot and time filter lift requests and prefill **Offer a ride**. Riders' day chips start with **Any time** (no time filter, no time field); picking a day adds the time field at the usual time. Drivers always have a day (Today by default). Bottom: one centre pill (on Android the page ends at the tab bar, so Home's bottom row needs only a small gap; iOS draws under its see-through tab bar and adds `BottomTabInset`) ("N rides · Show list" or "Offer a ride"), with space on the right for the app-wide bell button. Its panel lists request cards to answer, then "Your seats" (accepted with pickup time, waiting, or closed unanswered). Lists and panels open only when tapped. Keep new information off Home unless it's essential; the weekly goal and next trip live on Trips.
- [src/components/screen.tsx](src/components/screen.tsx) is the scrollable page wrapper and handles safe areas and the tab-bar inset. Pass `withTabBar={false}` for stack and modal screens, and `safeTop` for full-screen ones. Home is the exception: it's a full-bleed map with absolutely positioned overlay cards.
- Colours come from `Colors` in [src/constants/theme.ts](src/constants/theme.ts) through `useTheme()`. Add every new token to both light and dark. Map pins use the `primary`, `rider`, `campus` and `me` tokens. The brand colour is blue `#028DF4` (`primary`, with `primarySoft` as its tint); every other blue is a shade or tint of it. Colour means role: the bright brand blue (`primary`) is driving, the deeper shade (`rider`, `riderSoft`, `riderText`) is riding. For other drivers' rides, `riderStatus()` (store) gives available / requested / accepted / closed / full / completed / cancelled, and each status has its own colour token: deep-blue `rider` (available), yellow `requested`, teal `accepted`, grey `inactive` (closed / full / completed), red `danger` (cancelled label). `riderLook()` (ride-card) turns a status into card, badge and bell-row colours, and `pinColors()` (rides-map.types) gives Rider-view driver pins the same fill. The selected pin also gets a thick dark ring. Use these two everywhere rather than ad hoc colours, e.g. riding trip cards and lift requests on Trips match the blue riding dots on the week strip.
- Tabs have platform-specific files: `app-tabs.tsx` (`NativeTabs` with `sf`/`md` icons) and `app-tabs.web.tsx` (custom `expo-router/ui` tab list). Change both when tabs change.
- **Icons are Lucide (`lucide-react-native` on `react-native-svg`), never emoji.** All of them go through [app-icon.tsx](src/components/app-icon.tsx): `AppIcon` (one icon, by name from its `ICONS` map; add a Lucide icon there to use a new one) and `IconText` (an icon beside a line of text, replacing an emoji at the start of a string). `Button`, `Chip`, `Tag`, `Segmented` options, `IconCircle` and `Ribbon` (`fromIcon` / `toIcon`) take an `icon` name. Turn-by-turn steps carry an `AppIconName` too. Don't put emoji in UI strings or comments (typographic `→` and `●○` seat dots are fine). The tab bar still uses `Icon` below.
- `Icon` takes `{ ios, android, web }` names: SF Symbols for iOS, Material Symbols for Android and web (the tab bar only).
- Other platform-split components: `when-picker` (native uses `@react-native-community/datetimepicker`, which doesn't support web, so `.web.tsx` uses `<input type="date|time">`) and `install-storage`. A `.web.tsx` file must never import the native-only package.
- **Choosing a spot** (onboarding, Profile edit, the offer form, the search page) always goes through `SpotPicker` ([spot-picker.tsx](src/components/spot-picker.tsx)): laid out like Uber's. Stage 1 is a full-screen search list (Current location, Set location on map, the usual spot, popular spots; typing swaps in Photon matches). Any choice moves to stage 2, the map: tap or drag the pin, see the full street address, **Confirm spot** (‹ goes back to search). A new pin keeps the previous name until its street is known, then is named after it once (`streetAddress()`, e.g. "10 Francis Ryan Close, Mount Albert"), so the name never flickers. The suburb beside a driver's name (`useSuburbs`) likewise shows nothing until it's known, rather than a guess that then changes. Forms show the chosen spot as a `SpotPreview`: a small map with the pin, the name and the full address; tap it to change.
- Spot search in the picker uses Photon (photon.komoot.io, free OpenStreetMap geocoder, Auckland bounding box) in [src/utils/place-search.ts](src/utils/place-search.ts). Like OSRM it's fair-use only; swap it before launch.
- Bottom panels (Home's ride list, the bell notifications sheet) follow the standard sheet pattern: grab handle, swipe down to close, and a round icon-only close (X) button. The swipe is `useSwipeDown()` in [src/components/swipe-down.ts](src/components/swipe-down.ts), run on the UI thread with react-native-gesture-handler v3 (`usePanGesture` + `GestureDetector`) and Reanimated, because a JS-thread `PanResponder` lagged on phones. The root layout wraps the app in `GestureHandlerRootView`; a React Native `Modal` needs its own.
- Spots are where riders choose to be picked up (their door is fine). Other members see the spot name and pin; once a driver **accepts** a rider, `PickupAddress` ([pickup-address.tsx](src/components/pickup-address.tsx)) shows that driver the pin's full street address (`streetAddress()` in place-search.ts, Photon reverse lookup, cached) and a **Directions** button (Apple Maps on iOS, Google Maps otherwise), on Home (the accepted rider's pin) and ride detail (Pickups / Drop-offs under Your plan). Before accepting, drivers see only the spot name.

### Admin dashboard

A separate website in [admin/](admin/) (Vite + React, its own `package.json`; run it with `npm run admin` → http://localhost:5174). It's not part of the app's bundle or screen count, and the root `tsconfig.json` and ESLint config exclude it. It reads `EXPO_PUBLIC_*` values from the root `.env.local` (`envPrefix` in its vite.config), so private values never reach the browser.
- **Security lives in the database** ([0007_admin.sql](supabase/migrations/0007_admin.sql)), not the website: the publishable key is the only key. `is_admin()` is true only for people in `public.admins` whose session is **aal2** (signed in with an authenticator-app code; the site walks admins through TOTP set-up with `supabase.auth.mfa`). `am_i_admin()` ignores aal so the site knows to ask for the second step. Every admin read of private data (emails) and every change is a `security definer` `admin_*` function that calls `require_admin()` and writes to `admin_audit`. Add an admin with `insert into public.admins (user_id, note) select id, '…' from auth.users where email = '…';`.
- **Users:** `admin_list_users` (search, filters all / reported / banned, paging, or one `p_user`). Trips and seat requests are read directly (members can already read them).
- **Bans:** `admin_ban_user` sets `auth.users.banned_until` (Supabase then refuses sign-in and refresh), deletes their `auth.sessions`, cancels their upcoming offers (`cancelled_at`), and removes their upcoming lift requests and seat requests. The `block_banned()` trigger on trips, seat_requests and reports stops a banned member's leftover access token from writing anything, including inside `request_seat` and the other security definer functions. Admins can't be banned. The app maps "banned" sign-in errors to a "suspended" message.
- **Complaints:** members file `reports` from ride detail ("Report a problem" → [report-sheet.tsx](src/components/report-sheet.tsx); people on the ride other than you, a reason, optional details). RLS lets them insert only about someone else with `status = 'open'`, and read only their own. Admins work through them with `admin_list_reports` / `admin_update_report` (status open / reviewing / resolved / dismissed, team note). Keep the reason list in sync across the migration, the report sheet and `admin/src/format.ts`.
- Planned next, in this order: data dashboard, announcements and messages (shown in the bell panel), then rewards (details to come).

## Product guardrails

The app follows a "core loop" design brief, so keep the scope tight:
- The core function is "find a free seat with a neighbour already driving your way".
- Keep the screen count at 7 or fewer. It's at the limit now: sign-in, onboarding, Home, Trips, Profile, ride detail and offer. Adding a screen means merging or cutting one.
- Retention comes from "unfinished state": weekly trip progress, seats-filled progress and a community goal.
- Next candidate: push notifications (e.g. on a new seat request, an acceptance or a chat message).

Design reference: the route-matching options board is in the Figma file "Uniwaka 2025", on the page "Uniwaka (Vibe code)". It uses the "Uniwaka / App colours" variables and local Map pin, Chip and Result tag components.
