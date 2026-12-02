# Architecture

How Uniwaka is put together and why. For setup and commands see the
[Development guide](development.md). For what the app looks like to users see the
[User guide](user-guide.md).

## Product shape

- Non-profit demo for **New Zealand**. Every trip goes to or from Unitec (`CAMPUS` in
  `src/data/campus.ts`).
- Core job: *find a free seat with a neighbour already driving your way.*
- Retention comes from "unfinished state": weekly trip progress, seats-filled progress and a
  community goal.
- **Screen budget: 7 or fewer** (sign-in, onboarding, Home, Trips, Profile, ride detail, offer).
  New features must fit existing screens, or merge or cut one. Pickers are `Modal`s inside a screen,
  not routes. The "Report a problem" sheet is a `Modal` on ride detail. The admin dashboard
  (`admin/`) is a separate website, so it doesn't count.

## Stack

| Layer      | Choice                                                                   |
| ---------- | ------------------------------------------------------------------------ |
| App        | Expo SDK 58, Expo Router, React 19 + React Compiler, TypeScript          |
| Platforms  | iOS, Android, web (`"output": "server"`)                                 |
| Backend    | Supabase: Postgres, Auth, Realtime, RLS, `security definer` functions    |
| Maps       | `react-native-maps` on phones (built-in Google/Apple map), Leaflet + OpenStreetMap tiles on web |
| Routing    | OSRM (free OSM routing server)                                           |
| Geocoding  | Photon (Auckland bounding box)                                           |

## Routing and auth gating

`src/app/_layout.tsx` uses three `Stack.Protected` groups driven by `useAuth()`:

```
no session                → sign-in
session, no profile row   → onboarding
session + profile         → (tabs) [Home, Trips, Profile], ride/[id], offer
```

Screens never navigate after sign-in or onboarding. They update state and the guards switch
routes. A spinner shows while the stored session loads.

`offer` is a modal. It accepts `mode=need`, `direction` and prefill params used by "Post again"
(`place`, `lat`/`lng`, `time`, `seats`, `weekly`) and by "Ask for a lift" (`at`).

## State

Two React contexts, plus one small device-local store.

### `useAuth()` (`src/store/auth.tsx`)
Holds the Supabase session and the user's `profiles` row, mapping snake_case columns to the
camelCase `Profile` type. `saveProfile()` upserts, serving both onboarding and Profile → Edit.

### `useRides()` (`src/store/rides.tsx`)
The data layer for trips and seat requests.

- **Loading:** one embedded query fetches trips from the last 30 days and upcoming, with owner and
  rider profiles. A Realtime subscription on both tables triggers a debounced refetch.
- **`ME`:** the signed-in user's UUID is mapped to the constant `'me'`. UI code compares against
  `ME`, never the Supabase id.
- **Writes:** simple ones go through RLS (insert or delete your own trips, withdraw or decline
  seats). Everything else is a `security definer` function (see below). Actions are async, report
  errors with `notify()`, refetch, and creators return the new id (or `null`).
- **`now`:** a ticking clock. Use it instead of `Date.now()` during render (the lint purity rule
  rejects the latter).
- **`location`:** the device position if inside NZ, otherwise the campus, with a `fallback` reason.
  In `__DEV__` a map-picked test location overrides it.
- **Selectors** are exported from the same file: `isMyRide`, `myRequest`, `seatsLeft`, `iShared`,
  `onDriversWay`, `riderStatus`, `freshPending` and others. Only *accepted* seat requests take a
  seat.
- **Accept with undo:** `acceptWithUndo` / `undoAccept` keep one timer per seat request (4 s).

### `useMode()` (`src/store/mode.ts`)
Rider / Driver, remembered in `localStorage`. On web it's read after load so server rendering stays
`'riding'`. The `ModeSwitch` component sits at the same top-left spot on Home, Trips and Profile.
Explicit `mode=need|offer` links override it. The 🔔, weekly goal, Profile and ride detail are
shared across modes.

## Data model

Defined in `supabase/migrations/`.

| Table           | Purpose                                                                           |
| --------------- | --------------------------------------------------------------------------------- |
| `profiles`      | One row per user (name, neighbourhood, usual spot, `routeTo` = campus)            |
| `trips`         | Both kinds: `kind = 'offer'` (a ride) and `kind = 'request'` (a lift request)     |
| `seat_requests` | Links riders to offers; stores the rider's `pickup_place/lat/lng`                 |

Safety and access tables (migrations `0006` and `0007`):

| Table                                              | Purpose                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------- |
| `signup_settings`, `signup_allowed_domains`, `signup_testers` | Who may create an account (read only by the auth server) |
| `admins`, `user_bans`                              | Admin access (needs authenticator-app code) and banned users     |
| `reports`                                          | "Report a problem" submissions from ride detail                  |
| `admin_audit`                                      | Every admin change, written by `security definer` functions      |

Chat (migration `0008`):

| Table / function | Purpose                                                                       |
| ---------------- | ----------------------------------------------------------------------------- |
| `messages`       | Chat messages, one conversation per ride. No update or delete policy, so they remain a record for reports. `block_banned()` covers inserts |
| `chat_reads`     | When each member last read each chat (server time of the newest message), driving unread counts |
| `in_ride_chat()` | True for the ride's driver and its **accepted** riders. Policies and Realtime filtering use it |

The app applies the same rule with `canChat(ride)`. State lives in `src/store/chat.tsx`
(`useChat`, inside `RidesProvider`), and the UI is a bottom-sheet `Modal` in
`src/components/chat.tsx` (not a route, to stay within the screen budget).

A "Before User Created" auth hook (`hook_before_user_created`) allows `unitec.ac.nz` emails, listed
testers, or anyone while `open_signup` is true. The admin dashboard (`admin/`) is a separate site
using the same publishable key: the database, via `is_admin()`, enforces access, not the site.

Important trip columns: `direction`, `place`/spot coords, `depart_at`, `seats`, `notice_min`,
`max_extra_min`, `status` (a request becomes `matched` once a driver offers a lift), `cancelled_at`.

### Trip model

Rides and lift requests share `Trip`: a `direction` (`toCampus` / `fromCampus`) plus one
`place`/`spot`, the **non-campus end**. Use `routeOf()`, `meetingPoint()` and `endpoints()` from
`data/campus.ts`; never hard-code from/to.

`departAt` is always the time **at Unitec**: arrival for `toCampus`, leaving time for `fromCampus`.
Display it with `formatTripTime()` ("Arrive 8:30 am" / "Leave 4:30 pm").

Weekly repeating rides are stored once. The Trips week strip only *shows* them on later weeks;
nothing creates later rides yet.

## Security model

- The client uses the **publishable key only**; row-level security protects data.
- `seat_requests` deliberately has **no INSERT and no UPDATE policy**, so a rider can't create a
  request that bypasses checks or accept their own request.
- Privileged writes are `security definer` functions that validate the caller:

| Function               | Does                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `request_seat`         | Rider asks for a seat; enforces seats, extra-time limit, cut-off |
| `accept_seat_request`  | Driver accepts a rider                                           |
| `offer_lift`           | Driver offers a lift to a lift request (takes the start spot)    |
| `thank_driver`         | Rider thanks the driver                                          |
| `admin_*`              | Admin dashboard reads and changes; each calls `require_admin()` and writes to `admin_audit` |

- Cancelled rides load only for riders who had asked, never show on the map, never count as
  shared, and `request_seat` / `accept_seat_request` refuse them. A ride with seat requests is
  marked `cancelled_at`; one with none is deleted.
- Pins sit at chosen public meeting points, never at anyone's live or home location.
- **Who may join** is decided by the auth hook on the server, never in the app.
- **Admins:** `is_admin()` is true only for people in `admins` whose session has passed the
  authenticator-app step (`aal2`). `am_i_admin()` ignores that step, so the site knows to ask for it.
- **Bans** (`admin_ban_user`): set `auth.users.banned_until` so Supabase refuses sign-in, delete the
  person's sessions, cancel their upcoming rides and remove their upcoming lift and seat requests.
  The `block_banned()` trigger stops any leftover access token from writing, even inside
  `security definer` functions. Admins can't be banned.
- **Reports:** members can file one only about someone else, and read only their own. Only admins
  change a report's status or add a team note.

## Matching

Matching is **route-based, not radius-based** (`onDriversWay()` → `onTheWay()` in
`src/utils/timing.ts`). A rider and a driver match only when:

1. they go the same direction, **and**
2. the rider's spot is on the driver's way: the detour adds at most `max(5 min, 25% of the drive)`
   on real roads, **and**
3. the times fit (`timeFits()`): to Unitec the driver arrives at or up to 30 min before the rider's
   time; from Unitec they leave at or up to 30 min after.

Home has the Rider / Driver switch:

- **Riders** see drivers whose route passes their spot (map pins plus a list, soonest first).
- **Drivers** see open lift requests that fit their route (dashed line), plus the people on their
  own ride at their pickup spots.

## Pickup timing and driver safeguards

Drivers volunteer, so the app protects their time (`src/utils/timing.ts`).

- **Drive times** come from OSRM (`src/utils/routing.ts`): batched `table` requests for times and
  `route` requests for map paths, cached, at most about one request a second, with a straight-line
  estimate until an answer arrives. Weekday rush hours (7–9:30 am, 3–6:30 pm) add 30%. There is no
  live traffic.
- **`routes` snapshot:** timing functions take the `routes` snapshot from `useRides()` as their
  first argument. A new snapshot arrives as more times are fetched, so memoised components
  recompute. Don't read the cache any other way.
- **`planRide()`** works backwards from the fixed time at Unitec: each pickup adds its detour plus
  2 min, stops ordered by distance from the start.
- **Auto limits** (`autoNoticeMin` / `autoMaxExtraMin` in `offer.tsx`): requests close 30 min
  before departure, or 9 pm the night before when leaving before 7:30 am; 10 min of extra time, or
  15 when the direct drive is over 30 min. Drivers don't choose these.
- **Server backstop:** the database can't call OSRM, so `request_seat()` only refuses requests
  that are *clearly* too late or too far (straight-line, migration `0004`). Precise checks happen
  in the app.
- Requests past the cut-off leave the driver's inbox (`freshPending()`) but stay on ride detail
  with "Accept anyway".

## Map

`src/components/rides-map.tsx` and `.web.tsx` share one props type in `rides-map.types.ts`: `pins`,
a `route` line, `fitTo` points, `padding`, and optional `onPinDrag` / `onMapPress` for the spot
picker.

- **Phones use their built-in base map**: Google Maps on Android (needs
  `GOOGLE_MAPS_ANDROID_API_KEY`), Apple Maps on iOS, both through `react-native-maps` (works in
  Expo Go). OpenStreetMap's public tile server blocks app traffic, so don't add a `UrlTile` with
  it.
- **Web** uses Leaflet with OpenStreetMap tiles (`TILE_URL`; fair use only). Leaflet is imported
  lazily because it needs `window`.
- Don't add `mapPadding` for the Google or Apple logo. It stacks with `fitToCoordinates` edge
  padding and pushes pins up. That padding is in points on both platforms, so never multiply it by
  `PixelRatio`.
- Tapping a pin **zooms to street level** (about 3 km across) with the pin centred in the part of
  the map still visible between the cards, then opens its card. Closing the card frames all pins
  again.
- Pin kinds: `driver` 🚗, `rider` 🙋, `campus` 🎓, `me` 📍. `pinColors()` gives Rider-view driver
  pins the same fill as their card status.
- Home measures its overlay cards and passes them as `padding` so pins never sit under a card.

## UI conventions

- Shared blocks live in `src/components/ui.tsx` (`Segmented`, `Badge`, `Button`, `Chip`, …).
- `Screen` is the scrollable page wrapper (safe areas, tab-bar inset). Home is the exception: a
  full-bleed map with absolutely positioned overlay cards.
- **Colour means role:** green `primary` is driving, blue `rider` is riding. Ride statuses
  (`available`, `requested`, `accepted`, `inactive`, `danger`) each have a token. Use `riderLook()`
  and `pinColors()` instead of ad hoc colours.
- Tabs have platform files (`app-tabs.tsx` native, `app-tabs.web.tsx` web). Change both together.
- `Icon` takes `{ ios, android, web }`: SF Symbols on iOS, Material Symbols elsewhere.
- Keep new information **off Home** unless essential. The weekly goal and next trip live on Trips.

## Platform-specific code

| Concern            | Native                                   | Web                                  |
| ------------------ | ---------------------------------------- | ------------------------------------ |
| Session storage    | `expo-sqlite/localStorage`               | Browser `localStorage`               |
| Map                | `react-native-maps`                      | Leaflet                              |
| Date/time picker   | `@react-native-community/datetimepicker` | `<input type="date">` / `"time"`      |
| Tabs               | `NativeTabs`                             | `expo-router/ui` tab list            |

Importing `expo-sqlite` on web fails to resolve its wasm file, hence the split in
`src/lib/install-storage.ts` / `.web.ts`.

## Roadmap candidates

- Admin dashboard, next parts in order: data dashboard, announcements and messages (shown in the
  🔔 panel), then rewards
- Custom email sending (SMTP) so sign-in codes reach everyone; see
  [Launch sign-in emails](launch-sign-in-emails.md)
- Push notifications (new seat request, acceptance, chat message)
- Creating the later occurrences of weekly rides
- Swap OSRM for the Google Routes API (traffic-aware) behind a Supabase Edge Function
- Swap the public web tile server and the geocoder before launch

## Keeping these docs current

When you change behaviour, update the doc that owns it in the same PR:

| Change                          | Update                                            |
| ------------------------------- | ------------------------------------------------- |
| Screens, flows or copy          | `docs/user-guide.md`                              |
| Setup, scripts, env, deploys    | `docs/development.md` and the README table        |
| Data model, matching, security  | This file                                         |
| Anything an AI agent must know  | `CLAUDE.md`                                       |
