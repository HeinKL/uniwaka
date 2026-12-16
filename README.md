# Uniwaka

Free, non-profit community carpooling for **Unitec (Mt Albert campus), Auckland**. Every trip goes
to or from Unitec. Drivers offer spare seats, riders find a neighbour already driving their way.
There are no payments, fares or chip-ins.

Built with Expo SDK 58, Expo Router, React 19 and Supabase. Runs on iOS, Android and web.

## Documentation

| I want to…                                         | Read                                      |
| -------------------------------------------------- | ----------------------------------------- |
| Learn how to use the app (riders and drivers)      | [User guide](docs/user-guide.md)          |
| Run the project, seed data, build an APK           | [Development guide](docs/development.md)  |
| Test the app and report bugs                       | [Tester guide](docs/tester-guide.md)      |
| Understand how it works and why                    | [Architecture](docs/architecture.md)      |
| Set up sign-in emails for launch                   | [Launch sign-in emails](docs/launch-sign-in-emails.md) |
| Brief an AI coding agent                           | [CLAUDE.md](CLAUDE.md)                    |

## Quick start

```bash
npm install
cp .env.example .env.local     # add your Supabase URL and publishable key
npx expo start                 # press i / a / w, or scan the QR code with Expo Go
```

Without Supabase config the sign-in screen shows setup instructions instead of crashing. Full
setup, database migrations and demo data are in the [Development guide](docs/development.md).

## Scripts

| Command                   | What it does                                        |
| ------------------------- | --------------------------------------------------- |
| `npx expo start`          | Dev server (add `--clear` after changing env/deps)  |
| `npm run typecheck`       | `tsc --noEmit`                                      |
| `npm run lint`            | `expo lint`                                         |
| `npm run doctor`          | `expo-doctor`                                       |
| `npm run seed`            | Refresh demo data and demo accounts (needs `SUPABASE_DB_URL`) |
| `npm run sql -- <file>`   | Run any SQL file, e.g. a new migration              |
| `npm run set-password`    | Reset a test account's password                     |
| `npm run admin`           | Run the admin dashboard (`admin/`)                  |

## Project layout

```
src/app/          Routes (sign-in, onboarding, (tabs), ride/[id], offer)
src/components/   UI building blocks, map, pickers (some have .web.tsx variants)
src/store/        auth, rides (Supabase-backed), mode (Rider/Driver)
src/utils/        timing, routing (OSRM), geo, place search
src/data/         campus, places, types
admin/            Admin dashboard website (users, bans, complaints)
supabase/         migrations/ (schema + RLS + functions), seed/ (demo data)
docs/             Human-readable documentation
```

## Licence

All rights reserved. The code is public so people can read it, but it isn't licensed for reuse yet. Ask before copying or building on it.
