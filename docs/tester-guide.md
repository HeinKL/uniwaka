# Uniwaka tester guide

Thanks for helping test Uniwaka! It's a free, non-profit carpooling app for people travelling to or
from **Unitec (Mt Albert campus)**. This guide tells you how to get the app, what to try, and how to
tell us what you find.

You don't need to be technical. If something is confusing, that's a useful finding too.

## Before you start

- **This is a test version.** Some things are unfinished (see [Known limits](#known-limits)).
- **Use pretend plans or real ones, but don't rely on it to get anywhere yet.** Nobody is
  actually driving to pick you up during testing unless the team has told you otherwise.
- **Don't enter anything you wouldn't want the team to see.** Use a shop or street corner as your
  pickup spot, never your front door.

## 1. Get the app

The project lead will send you a link or instructions. Pick whichever matches your device:

| Device            | How                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------- |
| Android phone     | Open the install link we sent, download the **.apk** file and open it. Android may ask you to allow installs from this source: say yes for this one app. |
| iPhone / iPad     | Install **Expo Go** from the App Store, then open the link or scan the QR code we sent.      |
| Computer          | Open the web link we sent in Chrome, Safari or Edge.                                         |

If the app won't install or open, tell us your device and what happened (see
[Reporting a problem](#4-report-what-you-find)).

## 2. Sign in

In this test version you sign in with an **email and a password**:

1. Tap **Create account** and enter your email and a password (at least 6 characters).
2. Next time, tap **Sign in** with the same details.
3. Forgot your password? Ask the project lead to reset it for you.

> At launch this changes: you'll type your **Unitec email**, then a **6-digit code we email you**,
> with no password. We'll ask some of you to test that too. If we do, remember to check your junk
> folder, and tell us how long the email took to arrive.

Then set up your profile: first name, neighbourhood and usual pickup spot. **Use an example spot**
fills these in quickly.

## 3. What to try

Work through these in any order. For each, note anything that was confusing, slow, wrong or ugly.
You don't need to finish them all. Even a few helps.

### As a rider

Check the switch at the top left says **Rider**.

- [ ] Home shows a map of Unitec with driver pins. Tap a pin and read the details.
- [ ] Tap the **🔍** button. Switch between **To Unitec** and **From Unitec**. Change the time and
      your pickup spot. Do the rides on the map change?
- [ ] Tap the "🚗 N rides" button at the bottom. Is the list easy to read? Are the pickup times
      believable? Swipe it down to close.
- [ ] Tap a driver's pin. Does the map zoom in to street level and open a card with the details?
      Close the card: does the map show all the pins again?
- [ ] Tap **Request a seat** on that card. Does it say clearly that you're waiting for the driver?
- [ ] Withdraw the request. Does the ride go back to available?
- [ ] Pick a spot nowhere near any driver. Tap **Ask for a lift**. Is the form already filled in
      with your spot and time?
- [ ] Open **Trips**. Are your requests there? Try the **Upcoming** and **Past** tabs.

### As a driver

Switch to **Driver** (top left).

- [ ] Tap **Offer a ride** and post one going **to** Unitec, then one coming **from** Unitec. Was
      anything unclear on the form?
- [ ] On Home, do you see riders and lift requests near your route (the dashed line)?
- [ ] When a rider requests a seat, did you notice it? Tap **Accept**. Then try the **Undo** that
      appears for 4 seconds.
- [ ] Open the **🔔** button (bottom right). Do requests show up under "Asking to ride with you"?
- [ ] Cancel one of your rides. How does it look to a rider who had asked? (Test this with a friend
      if you can.)

### Everyone

- [ ] Switch between **Rider** and **Driver** on Home, Trips and Profile. Does the switch always
      stay in the same place?
- [ ] On a ride's page, tap **Report a problem**. Is it clear who you're reporting and what
      happens next? (Please use a test report and say it's a test.)
- [ ] **Profile**: edit your name or pickup spot, then save.
- [ ] Sign out and sign back in.
- [ ] Rotate your phone, switch to dark mode, make the text bigger. Does anything break?
- [ ] Turn off Wi-Fi and data for a moment, then try something. Is the message helpful?
- [ ] Anything that uses words like "neighbour" or dates: do they read like normal New Zealand
      English (for example "Tue 25 Nov")?

### Chat

Chat only opens between a driver and riders **they've accepted**, so try it with the demo
accounts or a friend (see below).

- [ ] After a driver accepts you, tap **💬 Message …** on the ride. Send a message.
- [ ] On the other phone, does the unread count appear on the button and in the 🔔 panel? Does
      the message arrive without you refreshing?
- [ ] A rider who is still **waiting** should *not* be able to open the chat. Check that.
- [ ] Send a very long message, an emoji, and a message with no internet. Anything odd?

### No friend handy? Use the demo accounts

Ask the project lead for the two demo accounts, **Test Rider** and **Test Driver**. They come
with trips already set up (an accepted seat with a chat, a request waiting for the driver to
accept, an open ride to request, and a lift request). Sign in as one on your phone and the other
on a computer or second phone to try both sides.

### Testing with a friend (best)

Two phones show more than one. Try this once:

1. Friend A offers a ride **to** Unitec tomorrow morning from a nearby suburb.
2. Friend B (Rider) finds it, requests a seat, and waits.
3. Friend A accepts. Does Friend B see it change? How long did it take?
4. Friend A cancels. What does Friend B see?

## 4. Report what you find

Send each problem to **the project lead** (or in the group chat we gave you). One message per
problem is easiest. Include:

```
What I was doing:      (e.g. "Requesting a seat on a ride to Unitec")
What I expected:       (e.g. "It says Requested")
What actually happened: (e.g. "Nothing happened and the button stayed grey")
Rider or Driver mode:  
My device:             (e.g. Pixel 8, Android 15 / iPhone 14 / Chrome on Mac)
Screenshot:            (please add one if you can)
Rough time it happened: (helps us find it in the logs)
```

Good reports are specific, but a rough "this felt wrong" is still welcome.

**How serious is it?** Say whichever fits:

- **Blocker:** can't sign in or use the app.
- **Bad:** a main thing doesn't work (can't post a ride, can't request a seat).
- **Annoying:** works, but confusing, slow or ugly.
- **Idea:** something you wish it did.

## Known limits

You don't need to report these. We know.

- **Drive times are estimates.** They use real road times but **not live traffic**. Weekday rush
  hours (7–9:30 am, 3–6:30 pm) add 30%, so times are rough.
- **Weekly repeating rides** are shown on later weeks, but the later rides aren't actually
  created yet.
- **No push notifications yet.** The app won't buzz your phone for a new request, acceptance or
  message. Check the 🔔 button and **Trips** for updates.
- **Spot search and drive times use free public services.** They can be slow, and the first
  search in a while may take a few seconds.
- **Demo rides may be pretend.** Rides from people named in `@uniwaka.test` emails are fake and
  expire after a few days. If you see no rides, tell us and we'll refresh them.
- **Sign-in is different at launch** (see [Sign in](#2-sign-in)).
- **Reports go to the team's admin site.** You won't hear back inside the app yet; the team may
  contact you another way.

## Privacy and safety while testing

- Pins sit at **meeting spots people choose**, never at anyone's live or home location.
- Your email is used only to sign you in.
- Be kind to other testers. Report anything that feels unsafe or inappropriate straight away.

## Questions

Ask the project lead. Thanks again. Your feedback shapes the app before launch.
