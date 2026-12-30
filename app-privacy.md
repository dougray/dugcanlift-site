---
layout: page
title: LIFT Privacy Policy
permalink: /app/privacy/
hide_title: true
---

# Privacy Policy

**LIFT** — the Android app (`com.dugcanlift.macrocalc`), the iPhone app and its
Apple Watch app, the Wear OS watch app, and the web app at
[dugcanlift.com/lift](/lift/)

Last updated: 7 December 2026

Coach, the app a trainer uses to read what you send, has
[its own privacy policy](/coach/privacy/).

## The short version

Everything you enter stays on your device. There are no accounts, no analytics,
no advertising, and no cloud sync, in any version. Nothing leaves your device
unless you do something that sends it:

- **Food search** sends the words you typed to Open Food Facts (Android and
  web). Barcodes are looked up on your device, in a copy of USDA's branded foods
  list; the web app downloads that list from dugcanlift.com the first time you
  need it. Android versions up to 1.19 send the barcode number to Open Food
  Facts instead.
- **Send to Coach** puts your log into an email that you address and send
  yourself.
- **A backup file** goes wherever you choose to save it.

The rest of this page is the detail, platform by platform, because the versions
do not all do the same things.

## What LIFT stores, and where

All of this is written to storage that belongs to LIFT on your device — the
app's private storage on Android and Wear OS, the app's own container on iPhone
and Apple Watch, and your browser's storage for the web app. It is never
uploaded. Photos you choose are read on your device and never leave it.

- Your calorie and macro goal, and the profile figures used to work it out
- Your food log: what you ate, how much, which meal, and when
- Your training log: exercises, equipment, sets, weight, reps, RPE, time,
  distance, and dates
- Saved routines, recipes, and your meal plan
- Bodyweight entries, tape measurements and your settings
- Your runs, walks and hikes: start and end time, distance, climb, and the GPS
  route recorded for each one (latitude, longitude, altitude, time and
  accuracy for each point)
- Your coach's name and email address, if you add them

On iPhone, LIFT's home-screen widget reads the same data from a storage area
shared only between the app and its widget.

## Location: recording runs, walks and hikes

LIFT uses your location for one thing — recording the route of a run, walk or
hike you started. It does not track you at any other time, and the route stays
on your device unless you send it (see Send to Coach below) or save it to
Health Connect or Apple Health.

- **Android** asks for precise location while you use the app, and never for
  background ("Allow all the time") location. GPS starts when you start a
  recording and stops when you stop it. A recording carries on if your phone
  locks or you switch apps because it runs as a foreground service, shown as
  the ongoing "Recording your route" notification. That is one of the two
  things the notifications permission is for; the other is the rest timer
  (see Notifications, below).
- **iPhone** asks for location only while you use the app, and never for
  "Always". A recording you start keeps going with the phone locked in your
  pocket, and iOS shows that LIFT is using your location while it does. GPS
  runs only while the recording screen is open: it starts when that screen
  opens and stops when you finish, cancel or leave it.
- **Apple Watch** uses location only while you are recording an outdoor
  activity on the watch, and runs a workout session during it to keep GPS on.
- **The web app** can only record while the page is on screen. It starts
  watching your location when you start a recording, stops when you finish, and
  keeps the screen awake in between. A recording in progress is kept in the
  browser's storage so a reload doesn't lose it.
- **Wear OS** does not use location.

Route maps are drawn on the device itself on Android, iPhone and the web, with
no map service involved.

## Health Connect and Apple Health

**Android — Health Connect.**

- *Reads:* your step count only — today's total for the dashboard, and daily
  totals for the weeks you send to a coach. It asks for permission to read
  history older than 30 days so those weeks are complete.
- *Writes:* a finished run, walk or hike, as an exercise session with its GPS
  route, distance and elevation gain — **only when you tap Export to Health
  Connect** on that activity. Nothing else is ever written, and write
  permission is only asked for at that moment.

**iPhone — Apple Health.**

- *Reads:* your step count (today's, and daily totals for Send to Coach) and
  your latest bodyweight, shown in Settings. Nothing else.
- *Writes:*
  - Strength sessions, as workouts, once you have connected Apple Health — when
    you end a live session, when you connect, or when you tap Sync now. A day
    logged after the fact gets an estimated time, marked as estimated.
  - Runs, walks and hikes, as a workout with its distance and GPS route, when
    you finish recording one.

**Apple Watch.**

- *Reads:* your heart rate and active energy, only while a strength session is
  running on the watch, to show your heart rate there. The watch also keeps
  the highest heart rate around each set, with the set. When the session ends,
  those figures and the session's average and highest heart rate are passed to
  LIFT on your paired iPhone with the session, where they stay.
- *Writes:* a strength session, as a workout, when you finish it on the watch;
  an outdoor activity, as a workout with its distance and route, when you
  finish recording one.
- *Reads, for the LIFT Face:* your step count for today, only to show it on the
  LIFT Face and on the LIFT complications on your watch faces. The watch asks
  for permission the first time, and you can say no and still use everything
  else; the face then says to allow steps, and never shows a zero it does not
  know. The count stays on the watch and is sent nowhere.

**The web app and Wear OS** do not use Health Connect or Apple Health at all.
The Wear OS watch's heart rate comes from its own sensor, and its step count
from its own step counter, as described under The watch apps.
The web app's steps are the numbers you type in.

Health data LIFT reads stays on your device and is never used for advertising.
It leaves only as the step and bodyweight numbers inside a Send to Coach email
you choose to send.

## Camera

- **Android** uses the camera only to read a food barcode when you tap Scan.
  The barcode is decoded on the phone; no image or video is kept or sent.
- **The web app** uses the camera only to scan the QR codes a LIFT watch shows
  when you move its food log across. They are decoded in the page, and the
  camera stops when you close the scanner or leave the tab.
- **The iPhone app** uses the camera only to read a food barcode when you tap
  Scan a barcode. The barcode is read on the phone; no image or video is kept
  or sent. Only the digits are kept, and only if you enter a food against
  them: those remembered foods stay on your phone. LIFT doesn't send them
  anywhere; they go into a backup file only when you save one.

## Notifications

- **iPhone** asks to send notifications the first time a rest between sets
  starts in a live session, and uses them for one thing: telling you the rest
  is over, including with your phone locked. The notification is scheduled on
  the phone, for a time on the phone; nothing is sent to or from anywhere. Say
  no and the rest timer still counts down on screen and on the lock screen;
  only the alert at the end is missing.
- **Android** never asks for notifications for the rest timer. If you have
  already allowed them, for recording a route, a rest between sets in a live
  session shows its countdown as an ongoing notification, and a second one
  says the rest is over when LIFT is not on screen. Both are made on the phone,
  for a time on the phone; nothing is sent to or from anywhere. If you have not
  allowed notifications, the countdown still runs on screen.
- **The web app** never asks to send notifications. When a rest ends, the page
  says so and, where the browser allows it, vibrates the phone.

## Progress photos

You can keep progress photos in LIFT on iPhone, Android and the web. In every
build, LIFT saves a smaller copy of each photo you choose, without the
original's location data or any other metadata. Progress photos are never
uploaded, never included in a backup file, and never sent to a coach. Deleting
a photo in LIFT, or deleting LIFT, removes them.

- **iPhone** uses the system photo picker, which shows LIFT only the picture
  you pick and gives it no access to the rest of your library. The copies are
  kept in LIFT's own storage on your phone, and left out of iCloud and computer
  backups of the phone.
- **Android** uses the system photo picker too, which needs no permission. The
  copies are kept in LIFT's private storage on your phone, which Android's
  cloud backup leaves out. A direct phone-to-phone transfer when you set up a
  new handset carries them, as it carries the rest of your log.
- **The web app** uses your browser's file picker, which on a phone may also
  offer the camera. The page asks for no permission. The copies are kept in
  your browser's storage on this device; clearing the site's data erases them.

## What leaves your device

### Food search (Android and web)

When you search for a food by name, the words you typed are sent to Open Food
Facts, an open, volunteer-maintained food database. The web app does the same
when you search for a packaged ingredient for a recipe.

What is sent: the text you typed. What is **not** sent: your food log, your
workouts, your goal, your weight, any identifier for you or your device, or
anything else. A number that is not a valid barcode is searched like any other
words.

**Barcodes are not sent.** LIFT looks them up on your device: first among foods
you have entered yourself, then in a copy of USDA's branded foods list. The web
app downloads that whole list from dugcanlift.com the first time you need it, so
the request says nothing about what you scanned or typed. Android versions up to
1.19 send the barcode number to Open Food Facts instead.

**The Android app** talks to Open Food Facts directly:

- Name search: `https://search.openfoodfacts.org`
- Barcode lookup, versions up to 1.19 only: `https://world.openfoodfacts.org`

**The web app takes one extra hop.** Browsers refuse to let a web page call
Open Food Facts directly, so the web app sends your search term to a small
relay we run instead:

- `https://lift-proxy.dugcanlift.workers.dev`

It is a Cloudflare Worker whose only job is to pass a food search or barcode
lookup on to Open Food Facts and hand back the answer; it refuses anything
else. Its source is `worker.js` in this site's repository. It has no database
and no storage of its own. Cloudflare keeps a copy of each answer for five
minutes so a repeated search is quicker — a copy of the answer, not of who
asked. Cloudflare operates the relay, and its own logging and privacy terms
apply, at <https://www.cloudflare.com/privacypolicy/>. Because the relay calls
Open Food Facts on your behalf, Open Food Facts sees the relay rather than your
device.

Open Food Facts has its own privacy policy, at
<https://world.openfoodfacts.org/privacy>. We have no affiliation with them and
no access to their logs.

**The iPhone app** searches food databases built into the app, so a food search
or a barcode there sends nothing at all.

### Importing a recipe from a web page

Two ways bring a recipe from a website into LIFT, and in both the browser hands
over the recipe it already has on screen. LIFT reads it on your device and
makes no request of its own, so the site sees nothing from LIFT.

- **Share from Safari (iPhone):** share a recipe page to LIFT.
- **Send recipes from your browser (iPhone, Android and the web):** a bookmark
  you save once. Tapped on a recipe page, it reads the recipe the page already
  contains and opens LIFT with it inside the link. You check the recipe before
  anything is saved.

### Send to Coach

Send to Coach builds a link holding your log and opens your own email app with
it written out, addressed to the coach you entered. You can read it, change the
recipient, or not send it; LIFT uploads nothing itself. The log rides in the
part of the link after the `#`, which browsers never send to a web server.

For the weeks you choose, the link carries: your name and an id for you, your
goal, sex, age and height if you set them, your training down to the set, your
food as daily totals (or item by item if you turn that on), steps, bodyweight,
tape measurements, and your runs, walks and hikes — each one's date, time, distance and climb —
plus your personal bests.

It carries **no GPS route** unless you turn on sending your last route, which is
off until you do. With it on, the link includes the route of your newest
activity only, with the **first and last 200 m removed** so it does not show
where you started or finished, and thinned to at most 150 points.

### Backups

There is no cloud backup, on purpose. Instead, **Save a backup file** writes a
file containing your log — food, training, weight, tape measurements, goal,
recipes, settings,
remembered barcode foods, and your runs, walks and hikes including their
routes — to wherever you choose. It
never leaves your device unless you move or send it somewhere. With routes in
it, it can show where you go, so treat the file with the same care as the log.

- **Android** turns off Android's Auto Backup, so nothing is copied to Google
  Drive. Direct phone-to-phone transfer when you set up a new handset still
  includes the app's data, and never leaves hardware you own.
- **iPhone** has no iCloud sync of its own. If your iPhone itself is backed up
  to iCloud or a computer, iOS includes app data in that backup as it does for
  every app, under Apple's terms, except progress photos, which LIFT leaves
  out.
- **The web app** keeps everything in your browser, which does not sync it
  anywhere. Clearing site data erases it, so keep a backup file.
- **Every LIFT app** (iPhone, Android and the web) can also export your
  training as a spreadsheet (a CSV file) and import a training history
  exported from Strong, Hevy or FitNotes. Both are files you choose and handle
  yourself, through the system's own file picker (no storage permission on
  Android): LIFT reads an import on your device and writes an export only where
  you save or send it.

## The watch apps

**Apple Watch.** Logs sets, food and outdoor activities on the watch. Food you
log there is passed to LIFT on your paired iPhone over Apple's own watch
connection, and the iPhone sends the watch your recent foods so they are quick
to pick. The watch app makes no network requests of its own. It can also show
your food log as QR codes for the web app to scan.

The watch's first screen, the **LIFT Face**, and the LIFT complications you can
put on Apple's own watch faces, show your day at a glance: calories and macros
against your goals, your steps, and, while a workout runs, the current set and
rest. To do that the iPhone sends the watch the day's food totals and your
goals over the same watch connection, and the watch keeps the last seven days
of the food you logged on the watch, your goals, and the running workout's
state in storage shared only between the watch app and its complications (an
App Group of its own; the iPhone app is not part of it). None of it leaves
your watch and iPhone, and your steps are read as described under Health
Connect and Apple Health.

**Wear OS.** Makes no network requests: the watch app has no internet
permission at all.

- **Food** you log is kept on the watch and shown as QR codes when you choose to
  export it; the LIFT web app reads them with the camera, as described above.
- **LIFT Link** pairs the watch with LIFT for Android, if you choose to, from
  the Watch card on the phone's Home screen. The two then talk directly over an
  encrypted Bluetooth connection, with no server, no account and nothing else:
  the day's workout goes to the watch (exercises, sets, target weights and your
  last numbers for each), and sessions you finish on the watch come back into
  your log on the phone. For this, both ask for the Nearby devices (Bluetooth)
  permission. The watch never searches for other devices; it only waits for
  your phone. The phone searches once, for LIFT's own watch app, to pair, and
  that search is declared never to be used to work out where you are. On
  Android 11 and older, Android itself requires location permission for any
  Bluetooth search; LIFT asks for nothing new there, because route recording
  already uses that permission.
- **Heart rate** is read from the watch's own sensor during a session you run
  on the watch, to show it on screen. The watch keeps only the highest heart
  rate around each set and the session's average and highest, and if you use
  LIFT Link they go to LIFT on your phone with the session. The watch asks for the Body sensors permission, or Heart rate on Wear
  OS 6 and later; say no and the session runs without it.
- **The LIFT Face** shows your day at a glance on the watch face: calories and
  macros against goals you set on the watch, your steps, and, while a workout
  runs, the current set and rest. It is built from what the watch already holds
  (the food you logged on the watch, your goals, and the running workout), and
  your phone sends it nothing for this. The watch keeps the last seven days of
  food totals for it. None of it leaves the watch.
- **Steps** for the face are read from the watch's own step counter through
  Wear OS's Health Services, not Health Connect, and only to show them on the
  face. The watch asks for the Physical activity permission (Activity
  recognition) from the Goals screen in LIFT, never from the face itself; say
  no and the face says to allow steps and shows calories instead. The watch
  keeps today's count and nothing else, and sends it nowhere.
- **Vibrate** is the buzz at the end of a rest. Android grants it when you
  install; it asks you nothing.

Your shopping list is shared with your paired watch the same way workouts
already are.

## Analytics, advertising, and tracking

There are none, in any version. LIFT contains no analytics SDK, no advertising
SDK, no crash reporting service, and no third-party tracking of any kind.

## Children

LIFT is not directed at children and collects nothing that would identify
anyone.

## Deleting your data

Uninstalling the app, or clearing the web app's site data, removes all of it.
Nothing is held anywhere else, so there is no account to close and no deletion
request to make. Copies you made yourself — a backup file, an email to your
coach, activities saved to Health Connect or Apple Health — are yours to delete
where you put them.

## Changes

If an app's behavior changes in a way that affects this policy, this page will
be updated and the date above revised.

## Contact

Questions: [{{ site.email }}](mailto:{{ site.email }})
