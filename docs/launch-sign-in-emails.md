# Getting sign-in codes ready for launch

Uniwaka has no passwords. To sign in, you type your Unitec email, we email you a 6-digit code, and you type the code into the app. This guide explains what has to be set up so those code emails arrive reliably when Uniwaka launches.

You don't need to be technical to follow it. Each step says who usually does it, roughly what it costs and how long it takes.

## The short version

Right now, while we're testing, the code emails come from a free sender that Supabase (the service that runs Uniwaka's database) provides. It is only for testing: it sends just a few emails an hour, and only to people on our Supabase team.

Before launch we need **our own email sender**, so codes reach every Unitec student and staff member quickly and don't land in junk.

| # | Step | Who | Cost | Time |
|---|------|-----|------|------|
| 1 | Buy a web address (domain) | Project lead | About NZ$30–60 a year | 15 min |
| 2 | Sign up for an email sending service | Project lead | Free to start | 10 min |
| 3 | Prove the emails are really from us (DNS records) | Whoever bought the domain | Free | 15 min, then up to a day to take effect |
| 4 | Connect the sender to Supabase | Developer | Free | 10 min |
| 5 | Ask Unitec IT to let our emails through | Project lead | Free | A few days for a reply |
| 6 | Test with real Unitec emails | Anyone with a Unitec email | Free | 15 min |
| 7 | Switch on "Unitec emails only" | Developer | Free | 1 min |
| 8 | Set up a sign-in for app store reviewers | Developer | Free | 30 min |

Steps 1 to 5 can start at any time. Steps 6 to 8 happen in the week before launch.

## Step by step

### 1. Buy a web address (domain)

Emails need to come from an address we own, such as `no-reply@uniwaka.nz`. Gmail or Outlook addresses can't be used to send emails from an app.

- Buy a domain such as `uniwaka.nz` or `uniwaka.org.nz` from a New Zealand registrar (for example 1st Domains or Freeparking). `.org.nz` suits a non-profit.
- Keep the login for the registrar somewhere safe and shared: we'll need it in step 3.

### 2. Sign up for an email sending service

This is the service that actually sends the code emails for us. We recommend **Resend**. **Brevo** is a good alternative.

| Service | Free plan (at the time of writing) |
|---------|-----------|
| Resend | 3,000 emails a month, up to 100 a day |
| Brevo | 300 emails a day |

Each sign-in sends one email, and people stay signed in afterwards, so a free plan is enough for the first few hundred users. Check the service's pricing page before launch in case the limits have changed.

- Create an account with the project email (not a personal one).
- Add our domain from step 1. The service then shows a few "DNS records" to copy: that's step 3.

### 3. Prove the emails are really from us (DNS records)

Email systems check that an email claiming to be from `uniwaka.nz` really is. We prove it by adding a few lines of settings, called **DNS records**, to the domain. Without them, codes go to junk or don't arrive at all.

- Log in to the registrar from step 1 and open the domain's **DNS settings**.
- Copy in each record the sending service shows you (they're labelled **SPF**, **DKIM** and sometimes **DMARC**). Copy them exactly.
- Back in the sending service, press **Verify**. It can take from a few minutes up to a day before it turns green.

### 4. Connect the sender to Supabase

*Developer step.* In the Supabase dashboard:

1. Go to **Authentication → Emails → SMTP Settings** and turn on **Custom SMTP**.
2. Fill in the details from the sending service. For Resend: host `smtp.resend.com`, port `465`, username `resend`, and an API key from Resend as the password. Sender address `no-reply@<our domain>`, sender name `Uniwaka`.
3. Go to **Authentication → Rate Limits** and raise **emails per hour** (for example to 100), so a busy morning doesn't block sign-ins.

The API key works like a password: don't paste it in chats, documents or code.

### 5. Ask Unitec IT to let our emails through

Every Uniwaka user has a `@unitec.ac.nz` email, so Unitec's email system decides whether our codes arrive. University systems often hold back automated emails from senders they don't know. This is the step most likely to cause problems, so start early.

Send Unitec IT something like this:

> Kia ora,
>
> We're launching Uniwaka, a free, non-profit carpooling app for Unitec students and staff. People sign in with a one-time code that we email to their @unitec.ac.nz address.
>
> The codes come from **no-reply@uniwaka.nz** (domain **uniwaka.nz**), sent through Resend, with SPF, DKIM and DMARC set up. Could you please make sure these emails reach inboxes promptly and aren't quarantined or delayed?
>
> Happy to send a test email whenever suits.
>
> Ngā mihi,
> (name, role, contact)

Change the address and service names if ours are different.

### 6. Test with real Unitec emails

Ask three or four people with Unitec emails (both staff and students) to sign in to the test app. For each one, check:

- The code arrives within a minute.
- It lands in the inbox, not junk or quarantine.
- The code works in the app.

If codes go to junk, go back to step 3 (check the DNS records are verified) and step 5 (Unitec IT).

### 7. Switch on "Unitec emails only"

During testing, anyone with any email can join. At launch, a developer runs one line in Supabase and from then on only `@unitec.ac.nz` emails can create an account:

```sql
update public.signup_settings set open_signup = false;
```

The developer also switches off the test password sign-in: remove `EXPO_PUBLIC_PASSWORD_SIGN_IN` from `.env.local` and from the `preview` profile in `eas.json`, so the app asks for an emailed code instead. Launch builds never have it.

People who joined with other emails during testing can still sign in, so remove those test accounts if they shouldn't stay.

**Delete the two demo accounts** (Test Rider and Test Driver). They have a simple shared password, so anyone could sign in as them. Run this in Supabase, and take `test_accounts.sql` out of `npm run seed` so they aren't created again:

```sql
delete from auth.users where email like '%@uniwaka.demo';
```

The fake `@uniwaka.test` members from the demo data should go too: `delete from auth.users where email like '%@uniwaka.test';`

### 8. Set up a sign-in for app store reviewers

Apple and Google test every app before it goes on their stores, and they need to be able to sign in. They can't receive a code at one of our inboxes, so a developer needs to set up a reviewer account they can actually use. Plan this before submitting the app.

## Needed now, while testing

Two settings in the Supabase dashboard (developer steps):

1. **Show the code in the email.** In Authentication → Emails → **Magic Link**, the email must include the code (`{{ .Token }}`). Until this is done, the email contains a link instead of a code.
2. **Turn on the "who can join" check.** In Authentication → Hooks, add a **Before User Created** hook: type Postgres, schema `public`, function `hook_before_user_created`. It's what will enforce "Unitec emails only" at launch.

Until our own sender is set up (steps 1 to 4), only people on the Supabase team can receive codes.

## Words used in this guide

- **Domain:** a web address we own, like `uniwaka.nz`.
- **Email sending service:** a company that sends emails from an app reliably (Resend, Brevo).
- **SMTP:** the standard way one system hands emails to another. Supabase hands our codes to the sending service through SMTP.
- **DNS records:** small settings on a domain. SPF, DKIM and DMARC are the ones that prove our emails are genuine.
- **Supabase:** the online service that runs Uniwaka's database and sign-in.
