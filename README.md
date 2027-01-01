# CareAlarm

Medication reminders that ring the patient like a phone call. Built with Expo SDK 58 and React Native 0.88. Runs on Android and iOS.

- **Patient phone:** at medicine time it rings full-screen, even when locked. The ring is the caregiver's recorded voice, or the medicine name read aloud (Android; iPhones use the alarm tone if there is no recording), at full alarm volume. Tapping **Answer** opens a call screen, which plays the recorded video, or the voice again. Two big buttons: **I took it** / **Remind me in 10 min**, where the patient can pick 5, 10, 15 or 30 minutes (only those that ring the same day and before the dose counts as missed). **Pick a time** rings at any later time that day, before the medicine's next dose; caregivers still get the "not confirmed" alert after 40 minutes. It is hidden when the caregiver does not allow late marking. **Skip dose** stops the reminders for that dose only; caregivers still get the "not confirmed" alert and see it as missed. If nobody answers, it rings again 12 minutes later, with the normal alarm tone. The app has four tabs along the bottom: **Today**, **Medicines**, **Calendar** and **People** (caregivers, the code and recent calls). A missed dose has an **I took it** button on **Today** and **Calendar**. Under **Settings → Late medicine** the caregiver chooses whether it can be marked: not at all, as taken just now (the default), or at any date and time. A caregiver can always set a dose whose time has come as taken or not taken, from **Today** or **Calendar**, also after the patient answered (a dose already taken needs **Edit** and a confirmation); the patient's phone follows after its next sync.
- **Caregiver phone:** links to the patient with an 8-character code. Adds medicines, alarm times, days (every day, some weekdays, every few days or one date, with optional start and end) and one message, voice or video, which can be played back or deleted there. Sees a calendar of every day (taken / missed / waiting / not yet / skipped), can skip a coming day there, and sees when the patient's phone was last online. Gets a free push alert at every medicine time, so they can call (or, under **Settings → Medicine-time reminder**, a ringing alarm on their own phone), another when the patient marks a dose as taken ("1/3 taken today. Next: Aspirin at 6:00 PM."), and another if the dose is still unconfirmed 40 minutes later.
- **Without a caregiver:** the patient handles the medicines: adds, changes, stops and deletes them, skips days, and marks a missed dose at any time. As soon as a caregiver links, that caregiver does it instead.
- **When the hands change:** records from before stay as they are. A new caregiver, or a patient whose last caregiver left, cannot change or delete the medicines that were already there, nor how earlier doses were answered. They can stop such a medicine or skip a day, and add a new one. This also holds for a second caregiver, and for one who comes back. Each medicine shows who added it and who changed it last (skipping a day does not count as a change). The database enforces all of this, except that it trusts the time the patient's phone gives for a dose answered before the change and uploaded after it.
- **Patient editing:** with a caregiver, medicines are locked on the patient's phone. A caregiver can allow the patient to add and edit them for a number of hours or days (up to 30 days). It locks again by itself, or at once with **Lock now**. The database enforces this, not only the screen. A patient with a caregiver never deletes medicines. Patients never record messages.
- **Offline-first:** the patient's phone schedules all rings locally, for each medicine's next three days. Recordings are cached on the phone. Confirmations are saved locally and uploaded when there is signal. Weak data only delays syncing; it never stops a reminder.

## Run it

Native modules are required, so **Expo Go will not work**. Use a development build.

1. Create a free [Supabase](https://supabase.com) project. In the dashboard:
   - set up account emails (see [Accounts and login](#accounts-and-login))
   - turn on the **pg_cron** and **pg_net** extensions
   - paste [supabase/schema.sql](supabase/schema.sql) into the SQL editor and run it
2. Copy `.env.example` to `.env.local` and fill in your project URL and publishable key.
3. Replace `com.example.medicall` in [app.json](app.json) with your own app id. Then run `npx eas init` so push tokens have a `projectId`.
4. For Android caregiver pushes, upload FCM V1 credentials with `eas credentials`. For iOS pushes, EAS creates the APNs key for you.
5. Build and run on a **physical device**:
   ```powershell
   npx expo run:android
   ```
   Alternatively, use `eas build --profile development`. iOS builds need a Mac or EAS. AlarmKit cannot ring in the iOS Simulator.

**Upgrading a database made before 2026-12-11:** run [supabase/add-medicine-dates.sql](supabase/add-medicine-dates.sql) once in the SQL editor, before using an app built after that date.

**Upgrading a database made before patients could edit medicines:** then run [supabase/add-patient-editing.sql](supabase/add-patient-editing.sql), then [supabase/add-late-taking.sql](supabase/add-late-taking.sql), then [supabase/add-dose-reminders.sql](supabase/add-dose-reminders.sql), then [supabase/add-call-history.sql](supabase/add-call-history.sql), once each in the SQL editor, before using the new app.

**Upgrading a database made before plans and limits:** then run [supabase/add-plans.sql](supabase/add-plans.sql) once, then deploy the `livekit-token` function again (see [Phase 2](#phase-2-live-video-calls)), and only then install the new app. After the SQL runs, video calls made with the old function still work but are not added to the call history.

**Upgrading a database made before caregivers were told about taken doses:** then run [supabase/add-taken-notice.sql](supabase/add-taken-notice.sql) once. The app needs no update for it.

**Upgrading a database made before the mascot was in caregiver alerts:** then run [supabase/add-mascot-alerts.sql](supabase/add-mascot-alerts.sql) once. The app needs no update for it. The alerts load the pictures in [supabase/mascot](supabase/mascot) from this project's public `mascot` storage bucket. For another project, upload them to its own bucket and change the address in `with_mascot()`.

**Upgrading a database made before missed doses were reported for phones offline for days:** then run [supabase/add-offline-alerts.sql](supabase/add-offline-alerts.sql) once. The app needs no update for it.

**Upgrading a database made before patients without a caregiver could handle their own medicines:** then run [supabase/add-self-managing.sql](supabase/add-self-managing.sql) once, before using the new app. Caregivers linked at that moment can still change everything. Who added a medicine is known only for those added after it.

Tests: `npm test` checks the scheduling logic. `npm run test:db` runs the schema, row-level security, rate limit and missed-dose alert job against an in-memory Postgres.

## Plans and limits

| | Free | Premium |
| --- | --- | --- |
| Length of a video call | 5 minutes | 30 minutes |
| Video calls a caregiver can start in 24 hours (every ring counts) | 10 | 30 |
| Video message for a medicine | no | up to 30 seconds |
| Voice message for a medicine | up to 15 seconds | up to 30 seconds |
| Patients per caregiver | 5 | no limit |
| Caregivers per patient | 3 | 3 |

The plan belongs to the caregiver. Reminders, alerts and syncing have no limit. When Premium ends, people and recordings already added stay.

- **Turn subscriptions on or off for everybody:** in Supabase, Table Editor → `settings` → `subscriptions`. Off gives everybody the Premium column and hides Premium in the app. Server limits change at once; phones follow at their next sync.
- **Give one caregiver Premium:** Table Editor → `profiles` → set `premium_until` to a future date. Nothing in the app sells Premium yet. Selling it needs in-app purchases from Google and Apple.
- **Change a number:** edit it in [supabase/schema.sql](supabase/schema.sql) (and run the changed function in the SQL editor) or [livekit-token](supabase/functions/livekit-token/index.ts) for the call length, and in [src/lib/plan.ts](src/lib/plan.ts), which the screens use.
- The length of a voice message is checked only by the app. Everything else is checked by the server, except that a call is ended by the phones.

Each side chooses what it calls the other ("Son", "Grandma") and can remove them: patients on the **People** tab, caregivers on the person's **Settings** tab. When a patient removes a caregiver, the patient's code changes. When the last one is gone, the patient handles the medicines.

## Appearance

The first time the app opens it asks, one step at a time, about color vision, text size and the permissions reminders need ([src/app/setup.tsx](src/app/setup.tsx)). Permissions can be allowed later in **Settings → Permissions**; color vision and text size can be changed in **Settings → Appearance**, along with the theme, dark mode and corners. All colors live in [src/lib/look.ts](src/lib/look.ts); `npm test` checks that every theme is readable and that each color-blind palette can be told apart.

## Accounts and login

People create an account with an email and password, and can log in again on any phone. The **account button** (top right) switches between accounts saved on the phone with one tap, logs out, or deletes the account. Only the open account rings on the phone.

Accounts made before logins existed (anonymous) see **Save my account**, which adds an email and password to the same account.

Supabase sends the emails, so set this up in its dashboard under **Authentication**:

1. **Quick start, for testing:** Sign In / Providers → Email → turn **Confirm email** off. Creating an account then needs no email at all.
2. **Before launch:** add your own SMTP server under Emails. Supabase's built-in sender is limited to 2 emails per hour. Then turn **Confirm email** back on.
3. In the email templates *Confirm sign up*, *Change email address* and *Reset password*, replace the body with [supabase/email.html](supabase/email.html), which shows a code. New Supabase projects on the free plan must do step 2 first to unlock these. **Forgot password does not work without it.**

| Piece | Where |
| --- | --- |
| Sign up, log in, switch, log out, delete | [src/lib/accounts.ts](src/lib/accounts.ts) |
| Keeping each account's data apart on one phone | [src/lib/park.ts](src/lib/park.ts) (pure, tested) |
| Forms | [src/app/login.tsx](src/app/login.tsx), [src/app/account.tsx](src/app/account.tsx) |

## How it works

| Piece | Where |
| --- | --- |
| Which rings should exist (repeat days, skipped days, first ring, retry or snooze, next 3 days it rings) | [src/lib/schedule.ts](src/lib/schedule.ts) (pure, tested) |
| Arming them as native alarms; iOS < 26 falls back to notifications | [src/lib/alarms.ts](src/lib/alarms.ts) |
| Sync: pull meds and media, push confirmations and planned doses | [src/lib/sync.ts](src/lib/sync.ts) |
| Call screen | [src/app/call.tsx](src/app/call.tsx) |
| Medicine-time alarm on the caregiver's phone, armed locally like the patient's | `armRings()` in [src/lib/alarms.ts](src/lib/alarms.ts) |
| Medicine-time push to caregivers (pg_cron every minute, Expo push API) | `remind_caregivers()` in [supabase/schema.sql](supabase/schema.sql) |
| Missed-dose push to caregivers (pg_cron every 5 min, Expo push API) | `alert_missed_doses()` in [supabase/schema.sql](supabase/schema.sql) |
| Taken-dose push to caregivers, with the day's progress (database trigger, Expo push API) | `tell_dose_taken()` in [supabase/schema.sql](supabase/schema.sql) |
| Live video calls: token, ringing, call screens | [livekit-token](supabase/functions/livekit-token/index.ts), [src/lib/calls.ts](src/lib/calls.ts), [src/app/video.tsx](src/app/video.tsx) (see [Phase 2](#phase-2-live-video-calls)) |

The patient's phone uploads its planned doses ahead of time as `pending`, and `alert_missed_doses()` adds any it did not plan when their time comes. Because of that, the server can still alert caregivers when the patient's phone is off, dead or offline, also for days. A late "taken" from the phone overwrites "missed" and does not send a second alert.

Ringing uses [`react-native-alarm-scheduler`](https://github.com/prashantrajm/react-native-alarm-scheduler):

- **Android:** uses `AlarmManager.setAlarmClock`. A foreground service keeps ringing through Doze and after the app is killed, and a full-screen ring screen shows over the lock screen.
- **iOS 26+:** uses AlarmKit, Apple's official alarm API. It rings through silent mode and Focus.

[Notifee](https://github.com/invertase/notifee), the usual choice, was archived in April 2026.

**Running cost:** about $0 at small scale. Supabase free tier covers 500 MB of database and 1 GB of file storage, enough for roughly 250 thirty-second videos. Expo push is free and relays through FCM and APNs. There is no telephony.

## Store policy risks, and how the design handles them

### Google Play

1. **Full-screen intent (`USE_FULL_SCREEN_INTENT`, Android 14+).** Play only pre-grants this to apps whose core function is calling or alarms. In the Play Console *Full-screen intent* declaration, declare the app as an **alarm** app (scheduled medicine alarms set by the user). If Google disagrees, the permission is not granted by default. The app checks for this and shows an **Allow full screen** button. Without the permission, the phone still rings with a heads-up notification; it just doesn't take over the lock screen.
2. **Exact alarms.** The app uses `SCHEDULE_EXACT_ALARM`, which the user grants in Settings. It does **not** use `USE_EXACT_ALARM`, which Play restricts to alarm-clock and calendar apps. On Android 14+ it is denied by default for new installs, so the patient screen shows **Allow alarms** until it is granted. Set the phone up together with the patient.
3. **Foreground service type `specialUse` (subtype `alarm`).** The alarm library declares it. Play Console asks for a justification and a short video. A suitable justification: "plays the medicine alarm and keeps the ringing screen alive until the patient answers."
4. **Battery optimization.** The app does not request `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, which Play restricts. It opens the system battery list instead (patients: **Settings → Permissions**). This matters in the Philippines: Oppo, Vivo, Xiaomi, Realme and Transsion phones kill background apps aggressively. Also turn on "Autostart" for CareAlarm during setup ([dontkillmyapp.com](https://dontkillmyapp.com) has per-brand steps).
5. **Health apps declaration and Data safety.** Medicine names and dose history are health data. Fill in the *Health apps* declaration and the Data safety form, and publish a privacy policy. In-app account deletion is built in (**Settings → Delete my account**). Play also asks for a web URL for deletion requests.
6. **No fake phone UI.** The medicine ring screen is clearly CareAlarm and does not use the system dialer or `ConnectionService`. Only real caregiver video calls use a *self-managed* `ConnectionService` (see [Phase 2](#phase-2-live-video-calls)). The app requests no phone or call-log permissions.

### Apple App Store

1. **No CallKit or PushKit for reminders.** Pretending a reminder is a VoIP call breaks Apple's rules: iOS terminates apps that receive a VoIP push without reporting a real call, and review rejects fake calls. AlarmKit is the sanctioned way to ring on the lock screen. CallKit and PushKit are used only for real caregiver video calls (see [Phase 2](#phase-2-live-video-calls)).
2. **AlarmKit (iOS 26+).** The user must allow it; the usage text is in app.json. On iOS the ring screen is the system's alarm UI (title plus an **Answer** button), not a custom screen. Answering may ask for Face ID or the passcode before the app opens. If AlarmKit is denied or unavailable (iPhone XS/XR and older cannot run iOS 26), the app falls back to **time-sensitive** local notifications. Those break through Focus but **not** silent mode.
3. **Critical Alerts (optional).** To make the iOS < 26 fallback ring on silent, request the Critical Alerts entitlement from Apple; medical use is an accepted reason. This is not wired in because it needs Apple's approval first.
4. **Guideline 1.4.1 (medical).** The app only repeats what the caregiver entered. It gives no dosing advice. Say this in the description.
5. **5.1.1(v) account deletion:** built in. **Privacy nutrition label:** declare Health data (linked to the user, not used for tracking).
6. **Background modes.** `processing` / background fetch (expo-background-task) re-syncs reminders. `voip` and `audio` are there only for live video calls, so a call keeps its sound when the phone is locked. Medicine rings never use them; keeping a reminder ringing with the audio mode is a common rejection reason.

## Phase 2: live video calls

A caregiver taps **📹 Video call** on a patient's medicines screen. The patient's phone rings like a real phone call. The patient answers with one big button and sees and hears the caregiver.

Calls use [LiveKit](https://livekit.io). It is open source (Apache 2.0), has an official React Native SDK with an Expo config plugin, and handles weak networks itself (simulcast, dynacast, adaptive stream).

### How a call works

1. **Caregiver** opens [src/app/video.tsx](src/app/video.tsx) with `ring=1`. It asks the `livekit-token` Edge Function for a token.
2. **[supabase/functions/livekit-token](supabase/functions/livekit-token/index.ts)** checks the caller with the caller's own JWT. `public.call_room(peer)` in [supabase/schema.sql](supabase/schema.sql) returns the room `call_<caregiver>_<patient>` only when the two are linked in `public.links`, in either direction; otherwise the function returns 403. It signs a 10-minute LiveKit token for that room only. When the caregiver is calling, it also rings the patient:
   - **Android:** a high-priority, data-only FCM message through Expo push (`profiles.push_token`).
   - **iOS:** a PushKit VoIP push sent straight to APNs (`profiles.voip_token`).
3. **Patient phone rings** ([src/lib/calls.ts](src/lib/calls.ts)):
   - **Android:** the push wakes the `medicall-call-push` notification task, even when the app was killed. The task reports the call to a **self-managed `ConnectionService`** ([react-native-callkeep](https://github.com/react-native-webrtc/react-native-callkeep)). The app then shows its own ringing UI: a heads-up notification with **Answer** / **Decline** buttons, or the full [incoming-call screen](src/app/incoming.tsx) when the app is open.
   - **iOS:** native code from [plugins/with-calls.js](plugins/with-calls.js) reports the call to **CallKit** the moment the VoIP push arrives. iOS requires this before any JavaScript runs. CallKit shows the system call screen, including on the lock screen.
4. **Patient answers.** The phone gets its own token for the same room and opens the call screen. If nobody answers within 45 seconds, both phones give up: the caregiver sees "did not answer".

**Time limit:** a call ends by itself 5 minutes after the second person joins, or 30 minutes if the caregiver has Premium. `livekit-token` sends the length to both phones. Both phones show "Less than 1 minute left" for the last minute. Android pauses the timer while the app is in the background; if both phones are in the background, the call ends when one is reopened.

**Call history:** `start_call()` adds each call to `public.calls` before it rings, and refuses when the caregiver reached the daily limit. The caregiver's phone fills in when the patient joined and when the call ended. Caregivers see their calls on a patient's **Today** tab, patients on **People** ([call-list.tsx](src/components/call-list.tsx)).

Background tasks are loaded from [index.ts](index.ts), not from a route: expo-router loads routes only when a screen shows, so a closed app would otherwise never ring.

The medicine alarms (`react-native-alarm-scheduler`) are not involved. Reminders and calls ring through separate systems.

### Weak-network fallback

- Both phones join with the camera on, sending 540p video.
- If this phone's `ConnectionQuality` stays `Poor` (or `Lost`) for **more than 5 seconds**, it unpublishes its camera and stops receiving the other camera. Audio keeps going, and the screen says "Weak signal: voice only". One button, **Turn video back on**, restores video.
- If the room is not connected within **15 seconds** (token request included), the call stops. On the patient's phone, the cached recorded video of the medicine that is due (or next) plays from the phone, with no data needed. This is `LocalMed.videoUri` from the normal sync; see `fallbackMed()` in [src/lib/schedule.ts](src/lib/schedule.ts). The caregiver gets **Try again**.

### Setup

1. Create a project on [LiveKit Cloud](https://cloud.livekit.io) (free "Build" plan). Copy its URL, API key and secret.
2. For iOS: in the Apple Developer portal, create an **APNs auth key** (.p8). The same key works for VoIP pushes.
3. Set the Edge Function secrets, then deploy:
   ```powershell
   npx supabase secrets set LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=... APNS_KEY_ID=... APNS_TEAM_ID=... APNS_BUNDLE_ID=com.example.medicall "APNS_KEY_P8=$(Get-Content AuthKey_XXXX.p8 -Raw)"
   ```
   ```powershell
   npx supabase functions deploy livekit-token
   ```
   For iOS **development** builds, also set `APNS_HOST=api.sandbox.push.apple.com`.
4. Rebuild the app (`npx expo run:android` / `eas build`). The new native modules are LiveKit, WebRTC, CallKeep and the VoIP push module.
5. Open the patient's app once with internet. It registers for call pushes then.

If you already ran an older `schema.sql`, add the new pieces by hand: the `voip_token` column on `profiles`, its column grant, and the `call_room` function.

**Tests:** `npm run test:db` checks `call_room` (linked pair from both sides gets the room; a stranger gets nothing) and that only the patient can set `voip_token`. The Edge Function type-checks with `deno check`. Calls themselves need two physical phones.

### Cost

- **LiveKit Cloud "Build" plan:** $0 with 5,000 WebRTC participant-minutes per month, as listed on [livekit.com/pricing](https://livekit.com/pricing) (verify before launch). A full 5-minute 1:1 call uses 10 participant-minutes, so that is about 500 such calls a month. A 30-minute Premium call uses 60, so about 80 a month. On the free plan the allowance is a hard cap, so there are no surprise bills.
- **Past that:** self-host the open-source LiveKit server on a small VPS in Singapore (lowest latency to the Philippines, roughly $5–10/month) with unlimited minutes. Point `LIVEKIT_URL` and the keys at it; nothing in the app changes.
- **Pushes:** Expo push and APNs are free.

### Store policy for calls

**Apple (CallKit / PushKit)**

- PushKit VoIP pushes are sent **only** when a caregiver starts a real call, and every one is reported to CallKit at once in native code. iOS kills apps that receive a VoIP push without reporting a call, and stops delivering them after repeated misses. That is why reminders never use PushKit.
- The CallKit screen shows "CareAlarm" and the caregiver's name. Calls are not added to the phone's Recents (`includesCallsInRecents: false`).
- **China:** Apple rejects apps that use CallKit in the China storefront (a Chinese regulation). Leave China out of the App Store territories, or turn calls off there.
- Background modes `voip` and `audio` are declared only for these calls. Describe the calling feature in the review notes and give the reviewer a linked caregiver/patient test pair.
- Privacy label: add **Audio data** and **Photos or videos** (used for app functionality, not stored). Calls go through LiveKit and are not recorded.

**Google Play (ConnectionService)**

- CallKeep runs in **self-managed** mode: the app draws its own call UI and registers no `PhoneAccount` for the system dialer. Self-managed mode needs only `MANAGE_OWN_CALLS`, which is not a restricted permission. The `CALL_PHONE`, `READ_PHONE_STATE` and `READ_PHONE_NUMBERS` permissions that the CallKeep plugin adds are removed with `android.blockedPermissions` in [app.json](app.json). Play reviews those as call-log/phone permissions.
- **Foreground service type `phoneCall|microphone`** (Android 14+): declare it in the Play Console as "ongoing video call that the user answered". It runs only while a call is active.
- **Full-screen intent:** the alarm declaration already covers reminders. Calling is also an approved use of full-screen intents if you later add a full-screen incoming-call notification (see the shortcut below).
- **High-priority FCM:** each call push shows a visible ringing notification. Android deprioritizes apps whose high-priority pushes show nothing.
- Data safety: camera and microphone are used for app functionality and are not stored.

### Not done yet

- **Android ringing is a heads-up notification**, not a full-screen lock-screen takeover. Its sound plays once (see the `shortcut:` comment in `calls.ts`). A looping full-screen `CallStyle` notification needs a small native module, because `expo-notifications` has no full-screen intent.
- If the caregiver hangs up before the patient answers, the patient's phone keeps ringing until its 45-second timeout. There is no cancel push yet.
- Untested on real devices: the iOS PushKit plugin code compiles only on a Mac/EAS build, and CallKit and VoIP pushes need a physical iPhone.

## Known limits

- Logging in and switching accounts need internet. After that the patient's phone works offline.
- Medicine changes reach the patient's phone when it next syncs: on app open, after each answered call, or through the background task (Android about every 15 min; iOS whenever the OS decides). Until then it rings by the old schedule, while missed-dose alerts already follow the new one. The caregiver screen shows "Last online" for this reason.
- Times are the patient's local wall-clock time. Doses already planned keep their original instant if the patient travels across time zones.
- On iOS < 26, at most 60 rings are queued (the iOS limit is 64). They are topped up on each sync.
- Supabase pauses free projects after a week with no API traffic. Patients' regular syncs keep it awake, but check this during testing pauses.
- Replaced recordings stay cached on the patient's phone (see the `shortcut:` comment in `sync.ts`).
