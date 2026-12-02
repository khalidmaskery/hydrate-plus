# Health+

A personal health app for Android, built with Capacitor. Its Home screen is a 0 to 100 health score from a Samsung Galaxy Fit3 (via Samsung Health and Health Connect). Hydration tracking, reminders and widgets are one section of it.

Formerly Hydrate+. The Android package id is still `com.hydrateplus.app`, so new versions install over old ones and keep your data.

## Screens (version 2)
Oura-inspired dark design with three daily scores from the Fit3, each 0 to 100 with its contributors:
- **Today:** Readiness, Sleep and Activity rings, a daily insight, ideal bedtime, heart rate through the day, steps and inactive hours, hydration quick-add, and today's tags
- **Readiness:** resting heart rate against your 14-day level, HRV balance (only if your band shares HRV), recovery index (when your heart rate bottomed out overnight), previous night, sleep balance, previous day activity, activity balance, blood oxygen and yesterday's hydration
- **Sleep:** sleep stages chart, time in each stage, total sleep, time in bed, efficiency, restfulness, latency, timing, sleeping heart rate, sleep debt, ideal bedtime and bedtime consistency
- **Activity:** steps by hour with inactive hours, stay active, move every hour, daily targets, training frequency and volume, recovery time, workouts and cardio capacity (VO2 max, if Samsung Health shares it)
- **More:** Hydration, Water history, Trends (week, month, 3 months for every score and vital), Journal (tags, notes, and which tags change your next night's scores), Workouts, Reminders, Settings (profile, targets, Health Connect access)

Scores: 85+ Optimal, 70 to 84 Good, 60 to 69 Fair, below 60 Pay attention. Wellness estimates, not medical measurements.
The Fit3 does not share HRV or body temperature through Health Connect, so those contributors are skipped. Health Connect only allows reads while the app is open, and the first read reaches back 30 days; Health+ keeps up to 120 days on the phone.

## Daily intelligence (on the phone, no AI service)
The first card under the score rings on Today. Code: `www/intel.js`.
- **Baselines:** for each measure, your median and typical spread over the previous 14 and 30 days (last night excluded). Needs 5 nights in the last 14 days.
- **Changes:** a change counts if it is at least one typical spread from your usual and above a minimum size (for example resting heart rate ±3 bpm, deep or REM sleep ±20%, total sleep ±30 min).
- **Linked patterns:** late workout or busy evening, short deep or REM sleep, three-day step spike, late bedtime, sleep debt, low blood oxygen with higher heart rate, journal tags, good recovery, a two-week heart rate drift, and changes with no clear cause.
- **Evidence:** each link is checked in your last 30 days (nights with the cause against nights without), giving high, medium or low confidence.
- **Output:** a Recover, Maintain or Push label, two or three plain sentences and one action, with details on tap. Helpful or not helpful feedback changes which findings come first.
- Nothing is sent anywhere. Wellness guidance, not medical advice.

## Widgets and dashboard
**Home-screen widgets** (touch and hold the home screen, tap Widgets, choose Health+, or use More, Settings, Home-screen widgets):
- **Scores (4x2):** Readiness, Sleep and Activity rings. Tap to open Today.
- **Single score (2x2):** one score you choose when you add it; tap to open that score.
- **Sleep (4x1):** last night's sleep score and time, and tonight's ideal bedtime.
- **Daily stats (4x2):** steps, resting heart rate, blood oxygen and water. Tap water to add a drink.
- **Water (2x1) and Water button (1x1):** as before.

Health Connect only shares data while Health+ is open, so health widgets show the numbers from the last time you opened the app. When those are from an earlier day the widget says so.

**Today dashboard:** tap Edit dashboard at the bottom of Today to show, hide and reorder cards: Scores, Daily insight, Daily stats, Sleep summary, Heart rate today, Activity, Hydration, Week at a glance, Latest workout, Ideal bedtime and Today's tags.

## Features
- Water: animated water-drop progress toward a daily goal (default 3.5 L)
- One-tap quick-add sizes (editable), custom amounts, undo, and a daily log
- Drink types: water, ORS, soup, laban, tea/coffee, with an electrolyte tracker
- Workout and hot-day bonus on the goal
- Pace indicator, streak, 7/14/30-day history chart, fix or backfill any day
- Daily reminders on a schedule you choose, with +250 ml and +500 ml buttons on the notification
- Home-screen widgets: a 2x1 with a wave water level, today's total and a one-tap add button, and a 1x1 one-tap button. They show the same percentage as the app
- Light, dark or automatic theme, JSON backup and restore, data stays on the phone

## Home-screen widgets
Two standard Android widgets that work on Samsung One UI:
- **Health+ water (2x1):** wave level and total for today, tap the button to add water (default 250 ml, editable in Settings), tap the left side to open the app.
- **Health+ water button (1x1):** tap anywhere to add water; the wave shows today's percentage.

Add one from Settings in the app, or touch and hold the home screen, tap Widgets, choose Health+.
Water added from a widget is queued on the phone and merged into the app log the next time the app opens, so nothing is lost. The wave updates on every tap but does not animate continuously (Android widgets cannot run animations).

Code: `HydrateStore` (shared prefs), `WidgetRenderer` (draws the wave bitmap), `BaseWidget`/`HydrateWidgetWide`/`HydrateWidgetSmall`, and `HydrateBridgePlugin` (the link to the web app).

## Web version (iPhone and any browser)
`www/` is also an installable web app (manifest, service worker, icons). It is published with GitHub Pages at `https://khalidmaskery.github.io/hydrate-plus/` by the **Publish web app** workflow.
- iPhone: open the link in Safari, Share, Add to Home Screen. Log from the home-screen icon, because Safari and the home-screen app keep separate data.
- Works offline once opened. No automatic reminders, widgets or Fit3 alerts on the web version (iOS web apps cannot schedule notifications); the Reminders tab shows a drink schedule to copy into the Clock app.
- One-time setup: the repo must be public (GitHub Free only serves Pages from public repos), then Settings, Pages, Source: **GitHub Actions**.

## Galaxy Fit3
The Fit3 cannot run third-party apps. It mirrors phone notifications:
1. Open Galaxy Wearable, select the Fit3.
2. Band settings, Notifications, App notifications, switch on Health+.
3. Wear the band. Optional: enable "Show alerts even when phone in use".

Water logging is done on the phone. Samsung Health does not share hydration through Health Connect, so water stays in Health+.

## Health score (Android app only)
Reads your Fit3 data through Samsung Health and Android Health Connect. Read-only: Health+ never writes to Health Connect, and the data stays on the phone.
- Data read: steps, distance, calories, exercise sessions, sleep, heart rate, blood oxygen.
- Setup: keep the Fit3 synced in Samsung Health (Settings, Health Connect sharing on), open Home, tap Connect, allow all types.
- Reads happen only while the app is open. Open Samsung Health first so the band syncs, then tap Refresh.
- **Score:** each day is 0 to 100 from up to four parts, and the headline is the mean of the last 7 full days (needs 3 scored days).
  - Hydration (25%): water vs that day's goal
  - Activity (25%): 60% steps vs goal (8,000), 40% exercise minutes in the past 7 days vs goal (300)
  - Sleep (30%): 70% time asleep vs target (7.5 h), 30% bedtime vs target (23:00)
  - Vitals (20%): 60% resting heart rate vs your own 14-day median, 40% average blood oxygen
  - Parts with no data are skipped and the weights rescale. Targets and weights are editable in Settings.
- Not a medical measurement. Wrist sensors can misread.
- Needs Android 8.0 or newer (minSdk 26). Code: `www/health.js` (score engine) and `HealthBridgePlugin.kt` (Health Connect reader).

## Build (GitHub Actions)
Push to `main` or run the **Build Android APK** workflow. Add these repository secrets to publish a signed release:
`KEYSTORE_B64` (or `KEYSTORE_B64_1` and `KEYSTORE_B64_2`), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
Without them the workflow builds a debug APK artifact only. `versionCode` is the run number, so each build installs over the last one.

## Local development
```
npm ci
npx cap sync android
```
`www/` is plain HTML, CSS and JS, so it can be opened through any static server for a browser preview (reminders need the Android app).

App id: `com.hydrateplus.app`
