# Demo accounts for testing

Uniwaka has two ready-made accounts, one for each side of the app. Use them to try requesting,
accepting and chatting without setting anything up first. Both already have trips that involve
each other.

| | Rider | Driver |
|---|---|---|
| **Email** | `demo-rider@uniwaka.demo` | `demo-driver@uniwaka.demo` |
| **Name in the app** | Test Rider | Test Driver |
| **Area** | Mt Albert (usual spot: Mt Albert shops) | Mt Eden (usual spot: Mt Eden Village) |
| **Password** | Ask the project lead | Ask the project lead |

The password isn't written here on purpose, so it never ends up in the code history.

## How to sign in

1. Open the app (Android test app, or the web link you were given).
2. Tap **Sign in** (not Create account).
3. Enter the email and password above.

These only work in **test versions**, which sign in with a password. The emails aren't real, so
the emailed-code sign-in used at launch can't reach them.

## What's already set up

Dates are counted from the last time the demo data was refreshed.

| When | What | What to try |
|---|---|---|
| **Tomorrow**, arrive Unitec 8:30 am | Test Driver picks up Test Rider at Mt Albert shops. The seat is **accepted** and they've exchanged 2 messages. | Open **💬 Message** on either account and reply. |
| **In 2 days**, leave Unitec 4:30 pm to Kingsland station | Test Driver's ride, with **no requests yet**. | As Test Rider: on Home pick **From Unitec**, tap the 🚗, then **Request a seat**. |
| **In 3 days**, arrive Unitec 9:00 am | Test Rider has asked for a seat and is **waiting**. | As Test Driver: open 🔔 and tap **Accept** (or **Not this time**). |
| **In 4 days**, arrive Unitec 8:30 am | Test Rider has **asked for a lift** from Mt Albert shops. | As Test Driver: switch to **Driver** on Home and find the 🙋 pin on your route. |

## Best way to test

Use two screens at once: sign in as **Test Rider** on a phone and as **Test Driver** in a
browser (or on a second phone). Then watch each action arrive on the other side: a request, an
accept, a message. Note how long each takes to show up.

Other testers use the same two accounts, so you may see their requests and messages too. Please
keep messages friendly and obviously test-like.

## When the trips run out

The demo trips go past after a few days. Ask the project lead to refresh them. A developer runs
`npm run seed`, which moves the trips to new dates and resets the chat. The accounts and their
password stay the same.

## For developers

- The accounts and their trips come from
  [supabase/seed/test_accounts.sql](../supabase/seed/test_accounts.sql), the last step of
  `npm run seed`. A re-run never changes the accounts themselves, only their trips, seat
  requests and messages.
- Change a password with `npm run set-password -- <email>` (typed privately in a terminal).
- **Delete both accounts before launch**, because anyone who learns the password can sign in:

  ```sql
  delete from auth.users where email like '%@uniwaka.demo';
  ```

  Also take `test_accounts.sql` out of `npm run seed`. This step is also in
  [launch-sign-in-emails.md](launch-sign-in-emails.md), step 7.
