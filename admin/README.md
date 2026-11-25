# Uniwaka Admin

The admin dashboard for the Uniwaka team: users, bans, complaints and the activity log. It's a separate website from the app and uses the same Supabase project.

## Run it

```bash
npm --prefix admin install   # first time only
npm run admin                # from the repo root → http://localhost:5174
```

It reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the app's `.env.local`.

## Who can get in

1. Sign in with your Uniwaka email and password.
2. Your account must be in `public.admins` (see `supabase/migrations/0007_admin.sql`).
3. Confirm with a 6-digit code from an authenticator app. The first time, the site shows a QR code to set it up.

The database checks all three on every request, so hiding the website isn't what keeps it safe.

## Hosting

Any static host works (Vercel, Netlify, Cloudflare Pages): build command `npm run build`, output folder `dist`, and set the two `EXPO_PUBLIC_` values in the host's settings. Never add `SUPABASE_DB_URL` or a secret key.
