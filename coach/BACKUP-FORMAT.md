# LIFT backup file — format v1

What `Save a backup file` writes, in all four LIFT clients. Not to be confused
with [SHARE-FORMAT.md](SHARE-FORMAT.md), which is the compact thing that rides
inside a coach link. That one is built to survive an email and is deliberately
lossy. This one is built to be restored, and tries not to lose anything.

There is no account and no server, so this file is the only way a log survives
a cleared browser, a reinstall, or a new phone. It is also the only migration
path between platforms.

## Envelope

```json
{
  "v": 1,
  "app": "lift",
  "saved": "2026-08-24",
  "data": { ... },
  "ext": { "ios": { ... } }
}
```

A reader must reject any file whose `app` is not `"lift"` — a LIFT Coach
backup is a different thing and will otherwise half-import.

## `data` — the common shape

Every client reads and writes these, and the field names match what each
platform already stores, which is why a browser backup restores on a phone.

**`food[]`** — `id`, `name`, `servings`, `calories`, `proteinG`, `fatG`,
`carbsG`, `fiberG`, `saturatedFatG`, `sugarG`, `sodiumMg`, `amountGrams`, `date` (`YYYY-MM-DD`), `loggedAt` (epoch ms), `meal`
(`BREAKFAST` | `LUNCH` | `DINNER` | `SNACK`).

**A food's figures are for one serving, and a reader multiplies them by
`servings`.** A weighed entry (`amountGrams` set) is `servings: 1` with the
figures for that weight. LIFT iPhone logs totals, so it always writes
`servings: 1`, and keeps the amount as typed in `ext.ios.food[id].quantity`
beside `servingUnit`.

**A drink's amount is `amountMl`.** An entry logged from a per-100 ml product
(a drink) has no weight, so it carries its volume instead: `amountMl`, a number
above 0, in **milliliters always**, whatever unit the person sees (fluid ounces
are display only). It is `servings: 1`, with figures that are the totals for that
volume, as `amountGrams` is for a weight, and it is never set beside
`amountGrams`. It is set only on an entry logged from a per-100 ml product, and
omitted otherwise: never `0`, never `null`. Editing a drink's amount rescales
its figures by new over old, as editing a weighed entry's does. A drink logged
before this has no `amountMl` and stays as it is. A build that does not know
the field ignores it, so an older build's restore loses only the ability to
correct that entry. LIFT iPhone keeps writing `quantity` and `servingUnit` in
`ext.ios.food` as before.

**Older iPhone files differ.** Before `quantity`, LIFT iPhone wrote the typed
amount as `servings` (140 for 140 g) beside figures that were already totals.
An `ext.ios.food` record with no `quantity` is one of those: a reader takes its
figures as they are, whatever `servings` says. A reader other than the iPhone
that keeps such a record as one serving adds `quantity` to it in the `ext` it
preserves, so that servings changed there later are not ignored.

**`workouts[]`** — `id`, `date`, `name`, `note`, `startedAt` (epoch ms), and
`exercises[]` of `id`, `name`, `equipment`, `note`, `sets[]` of `id`,
`weightLb`, `reps`, `rpe`, `durationSec`, `distanceMeters`, `side`, `isWarmup`.

**`isWarmup: true`** marks a warm-up set, and is **omitted when false**: never
`false`, never `null`. Warm-ups are left out of the next weight, a lighter
week's stall check, records, estimated-1RM charts and the counts LIFT keeps of
a week's and a year's work, so a file that lost the flag would quietly change
all of them. Every LIFT build writes it from the release that gives Android and
the browser a warm-up flag. Before
that, only LIFT iPhone recorded warm-ups, under `ext.ios` per set (below), and a
reader still takes the flag from there when the common field is missing. A
reader takes only `true`; anything else is a working set, never a failed
import. `rpe` is RPE in every build, whether its screens show RPE or RIR.

**`side` is `"left"` or `"right"`, and is omitted entirely when both.** Not
`"both"`, not `null`, not a bit — absent. A set with no `side` was performed
with both limbs, which is what every set written before per-limb logging
means, so an older file restores correctly with no migration and no guessing.
A reader that does not know the field ignores it and still restores the weight
and the reps; a reader that does must treat an unrecognised string as both
rather than failing the import, the same leniency this file asks for
everywhere else.

Named rather than packed into a number, unlike SHARE-FORMAT's `flags` bits,
and for the same reason `outdoor[]`'s bests are objects here: a share link is
squeezed into a URL that has to fit in a text message, and a backup is a file
a person opens, three platforms read, and a fourth may carry through without
understanding (see **A client MUST preserve an `ext` block it does not
understand**). A field you can read with your eyes survives that; a bitfield
survives it only as long as someone remembers to document it.

`side` is part of the identity of a lift for grouping and charting — name,
equipment *and* side, since a left-arm row and a right-arm row are no more the
same lift than a cable pulldown and a machine pulldown are. It is not part of
the identity of a *record*: sets still match on `id` when restoring.

A logged exercise that LIFT web started from a coach's per-side prescription
also carries `prescribed` (the prescribed sets, each with an optional `side`)
and `eachSide: true` — what the header counts the sets against. Informational:
a reader that does not know them ignores them and loses only the "L 1/3"
target, never a set.

**Heart rate, from a watch.** A set logged on a watch may carry `maxBpm`, the
highest heart rate the watch measured around it, and a workout may carry
`averageBpm` and `maxBpm` for the whole watch session. Each is a whole number
above zero and is **omitted when not recorded**: never `0`, never `null` written
for an unknown. A reader takes only a positive number and treats anything else
as not recorded, rather than failing the import. LIFT for Android writes them
for a session from its Wear watch, and LIFT iPhone for one from its Apple
Watch. Shown and never graded, and a phone-led session has none.

An iPhone workout is a day, and a day can hold two watch sessions. It writes
the common pair only when the day holds exactly one; with two or more it leaves
the common fields off and keeps each session's pair in `ext.ios.workouts` under
`heartRate`, a list of `{averageBpm, maxBpm}`. A merged average no watch
measured is never written. A file written before any of this restores
unchanged.

**`routines[]`** — saved templates: `id`, `name`, `folder`, `createdAt` (epoch
ms), and `exercises[]` of `id`, `name`, `equipment`, `targetSets`, `targetReps`,
`targetWeightLb`, `targetRpe`, `targetDurationSec`, `targetDistanceMeters`,
`note`. Written by LIFT for Android and the browser build. Every `target*` field
is optional, and absent means not prescribed, never zero.

**`outdoor[]`** — finished GPS runs, walks and hikes: `id`, `activityType`
(`RUN` | `WALK` | `HIKE`), `startedAtEpochMs`, `endedAtEpochMs`,
`distanceMeters`, `elevationGainMeters`, and `routePoints[]` of `latitude`,
`longitude`, `altitudeMeters` (`null` when the device reported none),
`recordedAtEpochMs`, `horizontalAccuracyMeters`. Optional `averageBpm` and
`maxBpm` (whole beats per minute) and `heartRateSource` (the name of where they
came from: a Bluetooth strap, a watch, Health or Health Connect) carry the run's
heart rate; each is omitted when unknown, never written as `null` or `0`, and a
value that is not a whole positive number restores as unknown. No per-second
heart rate readings are stored or carried. Field names are LIFT for
Android's own storage. All three LIFT builds write and restore it. Restore
adds activities whose `id` the device does not already have, compared
case-insensitively; an activity with no end or an unknown type is skipped. A
recording still in progress is never written, and a Health Connect or HealthKit
export record is never carried: a restored activity was not exported from the
phone it lands on. An `id` that is not a UUID may be given a stable UUID by a
client that needs one.

Saturated fat and sugar are grams and sodium is milligrams, **per serving**
like the other macros, on food and on a recipe. Absent or `null` means the
source did not say — never `0`. They have no goal. Files written before these
existed carried an iPhone's sugar and sodium under `ext.ios`; a reader should
still take them from there when the common field is missing.

**`goal`** — `calories`, `proteinG`, `fatG`, `carbsG`, `fiberG`.

**`settings`** — `focus`, `stepGoal`.

**`coach`** — `email`, `you`, `id`, `weeks`, `itemised`. The `id` is the thing
that matters: carrying it means a coach sees the same person after a restore
instead of a stranger joining their roster.

**`profile`** — `sex`, `age`, `heightIn`. **`weights`** — `{ "YYYY-MM-DD": lb }`.

**`tape`** — tape measurements, day → site → **inches**, beside `weights`:

```json
{ "tape": { "2026-12-01": { "waist": 32.5, "leftArm": 14.75 } } }
```

The site names, in display order, are `neck`, `shoulders`, `chest`, `waist`,
`hips`, `leftArm`, `rightArm`, `leftForearm`, `rightForearm`, `leftThigh`,
`rightThigh`, `leftCalf`, `rightCalf` (`dugcanlift-kit/data/tape-sites.json`,
the same table as SHARE-FORMAT.md's `tm` codes). Inches always, rounded to 0.01,
whatever the screen shows: LIFT iPhone stores centimeters and converts both
ways. A site not measured that day is left out; a day with no readings is left
out; the section is omitted when empty.

Restoring is **additive by (day, site)**, and **the device's reading wins**
where both have one, so an older file never overwrites a later measurement. A
reader skips junk rather than failing the file: a day key that is not
`YYYY-MM-DD`, a day that is not an object, a site it does not know, a value that
is not a finite number above 0. A file written before tape restores unchanged.
Body fat stays in `ext.ios.measurements`.

**`recipes[]`** — `id`, `name`, `servings`, `totalWeightGrams`, `ingredients[]`
of `{ rawText, item, qty, unit, grams, optional, note }`, `steps[]` (strings),
`nutritionPerServing` of `{ calories, proteinG, carbsG, fatG, fiberG,
saturatedFatG, sugarG, sodiumMg, estimated }`, `sourceUrl`, `sourceAuthor`, `sourceTranscript`, `prepMinutes`,
`cookMinutes`, `importedAt` (epoch ms), `tags[]` (strings).

Only `id`, `name` and `servings` are required. `rawText` is the contract for an
ingredient: every client runs the same parser, so a reader may reparse it and
treat `item`/`qty`/`unit`/`grams` as a cache. `ingredients[]` is in the order
the recipe lists them. `nutritionPerServing` is **per serving and never
pre-scaled**, and `null` means unknown — never write zeros for macros nobody
entered. Inside it, `fiberG` is **omitted (or `null`) when unknown**, never
written as `0`: a recipe can know its calories and not its fiber. A reader
takes an absent or `null` `fiberG` as unknown, not 0 g, and keeps a `0` as a
stated zero — files written before this carry `0` for a blank fiber field,
and nobody can say now which of those were unknown. The same holds for a
planned meal's `snapshotNutrition`. `totalWeightGrams` is the whole finished dish, in grams whatever the
screen showed; absent or `null` means not weighed.

**`tags`** is the person's own labels for a recipe ("dinner", "meal prep"), the
same key in all six Cook builds and in the Coach file's `recipes[]`. An array
of strings, **omitted when the recipe has none** (never `[]`). Each tag is
trimmed and kept in the case first typed; two tags equal ignoring case
(`toLowerCase()`, no locale) are one tag, and the order is the order they were
entered. A reader takes it **leniently**: a value that is not an array is no
tags, an entry that is not a string is dropped, then the rule above applies;
a tag is never cut to a length. **Restoring unions tags**: a recipe the device
already has keeps its own tags and gains the file's it does not have, compared
ignoring case, its own spelling winning; a recipe the device lacks takes the
file's. A restore never removes a tag, and a file written before tags restores
unchanged. Tags are a filter on the person's own recipe list and nothing else:
they are never in a plan link, a share, a total, an amount or a shopping list.

**`plan[]`** — planned meals: `id`, `recipeId`, `recipeName`, `date`
(`YYYY-MM-DD`), `meal` (`BREAKFAST` | `LUNCH` | `DINNER` | `SNACK`), `servings`,
`amountGrams`, `snapshotNutrition`, `snapshotNutritionPerGram`,
`loggedFoodEntryId`.

`snapshotNutrition` is the recipe's per-serving figure at the moment the meal was
planned, **not scaled by `servings`** — scaling happens where it is used.
`amountGrams` and `snapshotNutritionPerGram` exist only for a meal planned by
weight. `loggedFoodEntryId` is the `food[]` id the meal became when eaten, or
`null`. `recipeName` is kept so a meal still reads sensibly if its recipe is
later deleted.

**`rememberedBarcodes[]`** — a food the person entered once against a retail
barcode, so the next scan finds it: `code`, `name`, `brand`, `per100g` of
`{ calories, proteinG, carbsG, fatG, fiberG, saturatedFatG, sugarG, sodiumMg }`
(the `food[]` spellings, per 100 g), `servingGrams`, `rememberedAt`, `updatedAt`
(epoch ms). Written by LIFT iPhone from the release that adds its barcode
scanner; LIFT for Android and the browser build will adopt it. The section is omitted when there are none, and it is never part
of a share to a coach — backups only.

`code` is the barcode **normalised**: digits only, leading zeros stripped, so
`0036000291452` is `36000291452` and a short code can be under eight digits. A
reader must accept a code with or without its leading zeros and store the
normalised one. `calories`, `proteinG`, `carbsG` and `fatG` are required; every
other nutrient, `brand` and `servingGrams` is omitted when unknown, never `0`.

A reader skips a row, rather than failing the file, when: the code does not pass
the GS1 check digit (checked after left-padding to 14 digits, which leaves the
sum unchanged) or is all zeros; the `name` or any of the four macros is missing;
or a required macro is negative. A negative optional nutrient, or any value that
is not a number, is unknown. A date that is missing, not finite, or beyond
±8.64e15 ms is treated as missing: a bad `updatedAt` is the oldest possible, a
bad `rememberedAt` falls back to `updatedAt`.

Restoring merges **by `code`, newest `updatedAt` wins**, not the additive-by-id
rule below: an older backup never overwrites a later correction. Compare whole
milliseconds; equal keeps what is on the device; a missing date is oldest. The
newer row replaces the whole food, so a nutrient or brand it omits is cleared.
A file without the section changes nothing. No `v` bump: a client that does not
know it preserves it (see **Unknown sections**).

**`shoppingItems[]`** — lines the person added to their shopping list, typed or
from a recipe's **Add ingredients to the list**: `id`, `text`, `note`, `addedAt`
(epoch ms).

```json
{ "shoppingItems": [
  { "id": "6f1c2a9e-…", "text": "Chicken thigh, 600 g", "note": "skin on", "addedAt": 1764460800000 },
  { "id": "0b7d4e31-…", "text": "Birthday candles", "addedAt": 1764461000000 }
] }
```

`text` is the line as it reads on the list, and nothing parses it: "2 lb
chicken" is just the text. An item has no nutrition and is never part of a
plan link, a share to a coach, a total or a macro. `note` is omitted when there
is none, never `""` or `null`. `id` is written **lowercase**.

**`shoppingNotes[]`** — a note on a line the plan produces rather than one the
person added: `key`, `text`.

```json
{ "shoppingNotes": [ { "key": "greek yogurt", "text": "the 0% one" } ] }
```

`key` is the derived line's key exactly as the list derives it — the item name,
lowercased and trimmed — never re-normalised by a reader. A note follows its
line while the plan still produces it, and is kept but not shown when the plan
stops producing it, so it comes back with the line. A note on an added line is
that item's own `note`, not a row here.

Both sit under `data` beside `rememberedBarcodes`, are written by all three
LIFT builds from the release that adds them, and are omitted when empty.
A reader skips a junk entry rather than failing the file: an item with no `id`
or with blank `text`, a note with a blank `key` or `text`. A missing or
unreadable `addedAt` reads as the time of the restore. Restoring **merges
items by `id`**, compared case-insensitively, and **notes by `key`**; when the
device and the file both have one, the device's copy wins, and an older file
never deletes either. A file written before these sections restores unchanged.

Weights are **pounds** and distances **metres**, always, whatever the user sees
on screen — same rule as the share format, and for the same reason: a file that
mixed units would be unreadable the moment someone changed the setting. When a
food entry has `amountGrams`, it is the authoritative gram amount.
Display-unit preference (grams vs. ounces) is a device-local setting never
included in the exported record, so there is nothing to reconcile across devices
for that preference.

Steps are absent by design. The native apps read them from Health Connect and
HealthKit when needed rather than storing them, so they have nothing of their
own to hand over.

**Shopping-list ticks are absent by design too.** They mark items bought for one
week's shop, keyed by item name (an added line's tick is `added:<lowercase
id>`), and restoring last month's ticks would show this week's list as already
bought. The derived list is not stored anywhere; it is derived from `plan[]` and
`recipes[]`, so it rebuilds on restore. What the person wrote on it is stored,
and travels: `shoppingItems[]` and `shoppingNotes[]` above.

## The Coach backup's workouts

The Coach apps write a different file (`lift-coach-*.json`, not `app: "lift"`),
but its workout templates use this file's spellings for sides, so a template
reads the same in both. In `workouts[].exercises[]`:

- **`eachSide: true`** on an exercise done each side — every prescribed set on
  both sides (PLAN-FORMAT.md "Sides"). Omitted when false; never `false`.
- **`side: "left" | "right"`** on a prescribed set for one side only. Omitted
  when both — not `"both"`, not `null`.
- **`group: <positive integer>`** on an exercise in a superset or circuit
  (PLAN-FORMAT.md "Set types"). Adjacent exercises with the same `group` are
  one group; a group of one is no group, and is not written. Omitted when the
  exercise is not grouped; never `0`.
- **`kind: "drop" | "restPause"`** on a prescribed set that is a drop set or
  rest-pause. Omitted when straight — not `"straight"`, not `null` — and never
  written on an exercise's first set.

LIFT uses the same names. In LIFT web's and LIFT Android's backups, a
routine exercise carries `group`, and a logged workout's exercise and set carry
`group` and `kind`, which come from a coach's plan or a routine and are
information only. LIFT iOS writes no `routines` section of its own; it keeps one
from another platform and writes it back unchanged.

Their routines store a set count, `targetSets`, rather than individual sets, so
a routine exercise carries its sets' kinds beside the count:

- **`setKinds`**: an array by set position (index 0 is set 1) of `"drop"`,
  `"restPause"` or `null` for straight, e.g. `[null, null, "drop"]` for two
  straight sets and then a drop set. Index 0 is always `null`, because a first
  set is straight. Trailing `null`s are trimmed, and the array is never longer
  than `targetSets`. Omitted when every set is straight, never `[]`, so a
  routine with no kinds is written exactly as before. It goes only on an
  exercise with no `prescribed` list; where a coach's prescribed sets exist,
  each one carries its own `kind`.

Starting the routine copies `setKinds[i]` onto the `kind` of the set laid out
at position `i`.

A file written before these restores unchanged. An unrecognised `side` string
reads as both, an `eachSide` that is anything but `true` as not, a `group`
that is not a positive integer as not grouped, and a `kind` that is not
`"drop"` or `"restPause"` (case aside) as straight, rather than failing the
import. A kind on a first set is dropped. A `setKinds` that is not an array
reads as none; an entry in it that is not `"drop"` or `"restPause"` (case
aside) reads as straight; a non-null index 0 is dropped, and so is anything
past `targetSets`.

## The Coach backup's tape

A Coach backup keeps each client's days as the Coach app stores them, and a day
holding tape measurements from a client's link (SHARE-FORMAT.md `tm`) carries
them as **`tape`**: an object of the site names above to inches, never the
wire's two-letter codes.

```json
{ "tape": { "waist": 32.5, "leftArm": 14.75, "rightArm": 15 } }
```

Omitted when the day has none, never `{}`. Inches always, whatever unit the
client or the coach reads in. A reader drops what it cannot read -- a `tape`
that is not an object, a site it does not know, a value that is not a finite
number above 0 -- and keeps the rest of the day. Days restore as the rest of a
client's days do, and a file written before tape restores unchanged.

## The Coach backup's road picks

The Coach file also carries `roadPicks`, the Road Food items a coach has marked
for each client (PLAN-FORMAT.md "Road picks"):

```json
{ "roadPicks": { "a1b2c3d4": ["wendys-large-chili", "snack-rxbar-blueberry"] } }
```

An object keyed by client id, each value a list of item ids in the order they
were ticked. It is omitted by a Coach old enough not to have picks, and a file
without it changes nothing on restore.

**Restoring is per client, not per id.** There are no rows with ids of their
own to match on, so a client this device already has picks for keeps them — an
older backup must never delete newer work — and a client it has none for takes
the file's list. Removing a client takes their picks with them, the same way it
takes the meals and sessions made for them.

## The Coach backup's sent plans

The Coach file also carries `sentPlans`, the record of what each client was
actually sent. Coach built a plan link fresh on every render and handed it
straight to the clipboard, so once a workout template was edited the store no
longer said what the client got.

```json
{ "sentPlans": [ {
  "id": "3f2a…",
  "clientId": "a1b2c3d4",
  "sentAt": 1760745600,
  "payloadHash": "9c1f…",
  "payload": { "v": 1, "t": "plan", "l": "a1b2c3d4", "w": [], "k": [] }
} ] }
```

- **`payload`** is the plan payload as PLAN-FORMAT.md describes it, stored
  exactly as it was encoded — the payload, not the fragment, which would need
  inflating on every read and would become unreadable under a future `v`. The
  whole payload, not the training half: `r`, `m` and `rf` cost almost nothing.
- **`sentAt`** is epoch seconds, and **`payloadHash`** is SHA-256 over the
  payload's canonical form — every object's keys sorted at every depth, arrays
  left in their order. A send whose hash matches this client's newest send
  replaces that row rather than adding one, keeping its `id`, so an abandoned
  share and the one that followed it are one plan in every file.
- Kept to the newest **26 rows per client**. A backup must not grow without
  limit.
- Omitted entirely when there are none.

**Restoring merges by id and never deletes** — the library half's rule, not the
roster's: an older backup must not remove a send this device made since. Ids
compare case-insensitively like every other id in this file. The 26-row cap is
applied after the merge, so restoring two files cannot leave a client with more
rows than sending would. A file written before sent plans existed has no key at
all and changes nothing. Removing a client takes their sent plans with them,
the same way it takes the meals, sessions and picks made for them.

Nothing about the client is in it. A sent plan is what the coach wrote and
sent; the log the client sent back is `clients[].days`, as it always was.

## The Coach backup's shopping list

The Coach file also carries what the coach wrote on each client's shopping
list, at the **top level** beside its library keys rather than under a `data`
envelope, with the same two shapes as LIFT's `data.shoppingItems[]` and
`data.shoppingNotes[]` above plus **`clientId`** on every row, because a
coach's list is one client's:

```json
{
  "shoppingItems": [
    { "id": "6f1c2a9e-…", "text": "Chicken thigh, 600 g", "note": "skin on",
      "addedAt": 1764460800000, "clientId": "a1b2c3d4" }
  ],
  "shoppingNotes": [
    { "key": "greek yogurt", "text": "the 0% one", "clientId": "a1b2c3d4" }
  ]
}
```

- **`shoppingItems`** — `id` (written lowercase), `text`, `note` (omitted when
  none), `addedAt` (epoch ms), `clientId`.
- **`shoppingNotes`** — `key` (the derived line's key as derived: lowercased,
  trimmed, never re-normalised), `text`, `clientId`.
- Each is omitted entirely when there are none. `clientId` is Coach's alone;
  LIFT never writes it.
- Junk entries are skipped, never a failed import: an item with no `id` or
  blank `text`, a note with a blank `key` or `text`. A missing `addedAt` reads
  as the time of the restore.

**Restoring merges and never deletes** — the library half's rule, not the
roster's. Items merge by `id`, compared case-insensitively; notes on
`(key, clientId)`. When the device and the file both have one, the device's copy
wins, and an older file never deletes an item or a note made since. A file
written before these keys existed has neither and changes nothing.

A restore then **ends with a sweep**: items, notes and ticks whose client is not
on the device after the roster is restored are dropped, and so is an `added:`
tick whose item is gone. Coach builds that replace the roster on restore rely
on this to keep a list made for nobody out of every later backup; a build that
merges the roster runs the same sweep. Removing a client takes their items,
notes and ticks with them, as it takes their meals, sessions, picks and sent
plans; the removal's confirmation sentence is unchanged.

Ticks are not in the file, for LIFT's reason: they mark one week's shop. An
added line's tick is `added:<lowercase id>` in the build's own tick store, kept
per client, so it never ticks a derived line of the same name.

Nothing here reaches a plan link. A note or an added item leaves the link a
coach sends byte for byte what it was.

## Unknown sections

**A client MUST preserve a `data` section it does not understand**, exactly as it
must preserve an `ext` block. Read the file, keep the section, write it back out
unchanged on the next save.

This is what lets a section be added without bumping `v`. `recipes[]` and
`plan[]` were added to v1 on 2026-09-16, and a client older than that still
reads the file fine — but without this rule, restoring a new backup into an old
client and saving again would silently throw away every recipe. The sections a
client stores go out from its own data; everything else it read goes back out
as it came in.

## `ext` — what the common shape cannot hold

The clients are not a superset and a subset of each other. They overlap, and
each has fields the others have no home for. Those go under `ext.<platform>`,
keyed by the record id they belong to.

`ext.ios.recipes` carries, per recipe: `sugarG`, `sodiumMg`, and
`ingredientFoodRefIDs` — the position of an ingredient in `ingredients[]`, as a
string, mapped to its food-database reference. `ext.ios.plan` carries, per
planned meal: `plannedFor` (epoch ms). iOS's own `createdAt` is written as the
common `importedAt` rather than duplicated here. `ext.ios` also carries, per
food entry: `brand`, `servingUnit`,
`servingGrams`, `sugarG`, `sodiumMg`, `foodRefID`, `healthKitUUID`. Per workout
day: `focus`, `liveStartedAt`, `liveEndedAt`, `healthKitUUID`, and `heartRate`
when the day holds two or more watch sessions (above). Per exercise:
`exerciseRefID`, `primaryMuscle`, `orderIndex`. Per set: `orderIndex`,
`isWarmup` (also written in the common shape now; read from here when the
common field is missing), `completedAt`. Plus `measurements[]`, which is richer than the flat
`weights` map the common shape uses.

**A client MUST preserve an `ext` block it does not understand.** Read the file,
keep the block, write it back out unchanged on the next save. Without that rule,
restoring an iPhone backup into the web app and exporting it again silently
throws away every warmup flag and every gram of sodium the phone had recorded.
Preserving what you cannot read is the only thing that makes this file safe to
carry between platforms.

## Restoring

Additive, everywhere. Match on `id`, add what is missing, never overwrite what
is already there. Restoring last month's file onto a working phone must not cost
someone today's session. The trade is that a restore cannot undo a deletion,
which is the safer way round.

**Compare ids case-insensitively.** iOS writes UUIDs in upper case and the
browser generates them in lower case, so the same record can arrive spelled
both ways. An exact string comparison treats them as two records and duplicates
the entry on every round trip between a phone and a browser. This applies to
every section — `food`, `workouts`, `recipes`, `plan` — and to references such
as `recipeId` and `loggedFoodEntryId`.

**A record whose id is not a UUID is still a record.** Web falls back to a
non-UUID id where `crypto.randomUUID` is unavailable. A client that stores UUIDs
must derive a stable one from the string rather than skip the record — skipping
a recipe orphans every planned meal that points at it. Stable matters: the same
string must give the same UUID on every restore, or the additive rule stops
recognising what it already has. Every reference to that record — a planned
meal's `recipeId` — goes through the same derivation, so the link survives.

The limit, stated rather than discovered: the derived UUID is what that client
writes back out, so the record returning to the browser it came from is a new id
there and restores as a second copy. It is rare — `crypto.randomUUID` exists in
every browser serving over HTTPS — and duplicating a record is recoverable where
skipping it is not.

**A planned meal whose recipe is in neither the file nor the device is
skipped.** It would render as a meal with nothing behind it.

## Known lossy conversions

iOS stores kilograms and nutrition as decimals; the file is pounds and whole
numbers. A kg → lb → kg round trip lands within 0.1 lb, and calories round to
the nearest whole. Nothing else is lost as long as `ext` is preserved.
