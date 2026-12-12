# LIFT

A progressive web app for tracking food and training, served from `/lift/`.

## Barcodes

A typed barcode is answered in the browser and never sent anywhere: what the
person entered before (`remembered.js`), then USDA's branded foods
(`branded-foods.js`), then "enter it once". Names still go to Open Food Facts, and
are also searched in the same database once it is on the device (below).

The database (47 MB, 21 MB gzipped) is in no repository. `branded-foods.json`,
dugcanlift-kit's bytes, names a release asset and both its hashes;
`node script/fetch-branded-foods.mjs` puts it in `foods-db/` (gitignored),
where Jekyll copies it into the site. The page downloads it from this site on
the first barcode, checks it, keeps it in the `lift-branded-foods` cache (not
the shell's, so an app update leaves it) and reads single pages of it with
`sqlite-read.js`, a read-only reader that `sqlite-read.test.mjs` checks against
SQLite itself. A new release: copy the kit's new `branded-foods.json` here.

There is no camera scanning on the web. A drink is listed per 100 ml, so it is
logged in ml or fl oz and carries `amountMl` (BACKUP-FORMAT) in place of
`amountGrams`: milliliters always, `servings` 1, the figures the totals for that
volume. Its amount can be corrected, and the figures rescale by new over old as a
weighed entry's do (`food-amount.js`). Its name still ends in the volume, so a
build that does not know the field reads what was poured. A name that ends in
the amount logged, a volume or a weight ("Oats, 40 g", as Android writes it),
follows a corrected amount (`savedName`); any other size in a name is left. A drink logged before
that has no `amountMl` and edits by servings as it did. A remembered food cannot
be a drink: it is per 100 g.

### Name search (`name-search.js`)

A name typed into the food search is also looked up in the same file, and
nothing is sent for it: remembered foods first, then USDA's. It is read only
when the file is already on the device: a name search never starts the 21 MB
download by itself, and offers it instead. The `search` table is FTS5
(contentless, `detail=none`, `unicode61 remove_diacritics 2`); `sqlite-read.js`
has no SQL, so `name-search.js` reads the index's own files: `search_idx` to the
leaf page a word starts on, then that page and the few after it, each a
`search_data` row. Every word but the last must be a whole word and the last
may be a start, as LIFT iPhone's FTS5 search does. At most 1,500 matches are ranked (by code,
when more match), a name that starts with what was typed first, then the shorter
name, and the best 25 are shown. `name-search.test.mjs` checks the reader against
SQLite's own `MATCH` on the real file. Measured on it, in a browser, a search
takes 10 to 220 ms and reads 0.1 to 3.2 MB of the 47; a scan of `products`
instead reads all 34 MB and takes about 2 s.

## Left and right (`sides.js`)

A set may record a side. **Absent means both**, which is what every set logged
before this meant, so nothing in a browser is migrated, rewritten or asked
about on load -- and "both" is never written out, nor a side defaulted to left.
Whether an exercise is logged per side is the lifter's own choice, kept by
`matchKey` under `lift.perSide` and pre-ticked when the name reads unilateral.
It is deliberately not in the backup: it is a preference about this screen, not
a record of training, and the sets carry their own sides, so a restored log
still shows them.

`sides.js` holds the rules -- the flags bits, the grouping key, and the
imbalance maths -- so `node --test lift/` checks them rather than an eye. The
imbalance figure is `(strong - weak) / strong` on estimated 1RM, over the same
window the chart draws, and it appears only once both sides have three sessions
in it. Tracked and shown, never targeted: no goal, no threshold, no colour and
no advice, the same discipline saturated fat, sugar and sodium are held to.

On the wire: the share link's set tuple carries the side in `flags` bits 1-2
(0 both, 1 left, 2 right) beside the warmup bit, so a decoder that has never
heard of sides still reads the weight and the reps; a backup carries the named
field `side: "left" | "right"`, omitted when both. See `coach/SHARE-FORMAT.md`
and `coach/BACKUP-FORMAT.md`.

A coach's plan can carry sides too (`coach/PLAN-FORMAT.md` "Sides"): `b: 1` on
an exercise done each side, and the same flags bits in a sixth set position for
a set on one side. Accepting an each-side exercise turns per-side logging on for
that lift. A started session keeps the prescription on the exercise
(`prescribed`, `eachSide`): the header counts against it -- `L 0/3 · R 0/3`,
and `L 4/3` when over, never capped -- the L / R offer starts on the side the
next unfilled prescribed set names, and Add set prefills from that set. Sided
sets are logged as they are done rather than pre-filled; two-sided sets are
copied in as before. A named set on a lift not logged per side shows L / R
(with Both) only until it is logged, without touching the per-side preference.
Progression, imbalance and volume read the log, never the plan.
`plan-sides.test.mjs` also pins how a build without any of this reads such a
plan: as ordinary two-sided sets, weights and reps intact.

## What you were asked to do, and what you did (`plan-log.js`)

A coach's plan and your log have always been two separate claims -- `training`
is what was sent, `workouts` is what happened -- and they were shown side by
side nowhere. Train is one day at a time, so a booked Wednesday is invisible on
Thursday, and **Next is disabled past today**, so a Friday that has not happened
could not be looked at at all. That is why the card is a **week** rather than a
marker on a day: the days a lifter cannot reach are the ones they most need to
see mid-week.

It sits on Train under the coach's own card for the day, runs **Monday to
Sunday** around the day on screen (a fixed constant -- a rolling seven days
would move a booked Tuesday out of "this week" overnight and describe the same
plan two ways on two days), and has its own `‹ ›` to read the week either side.
One day is open at a time, and by default it is the day Train is showing;
tapping a row opens it, and moves Train to it when Train can show it.

Four verdicts. `logged`, `not logged` and `not booked` are **Coach web's words,
unchanged** (`coach/plan-log.js`), so a lifter and their coach describe the same
week the same way. `to do` is this side's own, because only the person living
the week has a day that has not happened yet, and calling one an absence would
invent a failure out of a Wednesday. Coach's fourth state, `outside the log they
sent`, cannot arise here -- the log is on the device -- and Coach's footer is a
sentence about somebody else, so this card has its own.

The join is the same as Coach's: days on date, exercises on `name|equipment`
and then on name alone (the substitution, labelled), sets counted and never
paired one to one. One thing this side has that Coach's does not is
`startedSessionId`, which says which session a booking was started as -- used
only to pick the right session out of a day that holds two, never to claim a
session logged on one day answers a booking on another. A session lifted the day
after the one it was booked for is a booked day with nothing logged **and** a
session of its own, adjacent on screen, with nothing claimed about the two.

Sides are `LiftSides.targetsLabel` -- the same `L 3/3 · R 2/3` the session
header has shown since per-side prescriptions shipped, called with the same two
arguments, so the card and the session cannot disagree. A day still ahead shows
`Each side · L 4 · R 3` instead, the prescribed card's own sentence: `L 0/3` is
true during a session and a nought nobody has had the chance to earn on a
Friday.

**Nothing new travels, nothing new is stored and nothing new is asked for.** No
wire change, no new key, no new permission; the card reads `training` and
`workouts` exactly as they already are.

**You are not being graded.** No score, no percentage, no streak, no colour on a
day nothing was logged against, nothing carried between weeks and nothing
comparing anything. `lines()` flattens every sentence the card can produce so
`plan-log.test.mjs` can hold the whole screen to that list rather than an eye
holding one render of it. A week that books nothing is **no card at all** --
never an empty frame explaining itself.

**Meals are stated, never answered.** A coach can book meals as well as sessions
(`coach/PLAN-FORMAT.md`'s `m`), and accepting a plan files them in `plan` beside
the ones you place yourself. The card lists the ones a coach booked --
`Dinner · Beef Chilli · 2 servings`, under `Meals`, with `2 meals booked` on the
day row and `3 meals booked` in the head -- and says **nothing whatever about
what you ate**. Coach's card does the other half too: it names the foods the
client stamped with that slot, above a count of the day's foods so
`Nothing logged at lunch` cannot read as `they ate nothing`, under a note saying
it cannot know whether the dish was the one it booked. None of that half is
here. Your food log is on the Food screen, dated, and reading it back to you in
the third person tells you nothing you did not already know -- so no per-slot
verdict, no food count, no macros beside a booked dish, no figure for meals
eaten, and no meal footer. `loggedFoodEntryId` means this device really does
know a planned meal was logged, and it is still not printed: a tick on some meal
rows and a blank on the rest is a score with the numbers filed off, and Cook's
own plan already shows it where `Log it` can act on it.

What is left is the thing no other screen gives you: **the food booked for a day
you cannot reach.** Cook's plan shows seven days from today and Train shows one,
so a dish booked for next Thursday was legible nowhere until you arrived at it.
`to do` carries a booked meal as it carries a session -- a dinner on Thursday is
a plan, not an absence -- and a day in the past that booked only food carries no
verdict at all, because there is no `not logged` for a meal. A **plan of meals
with no training is now a card**, where before there was none. Only a coach's
meals: a dinner you placed yourself is yours to move, and holding it up on a card
headed "your coach's plan" would make an expectation out of your own
note-taking. A week a coach booked no meals in reads exactly as it did before
any of this, which `plan-log.test.mjs` pins line for line against the card as it
shipped.

`plan-log.js` is in `sw.js`'s `SHELL`, so **bump `CACHE` when it changes.**

## Programming: equipment, rotations, the next weight (`my-equipment.js`, `rotation.js`, `progression.js`)

Ports of LIFT iOS's `MyEquipment`, `RoutineRotation` and `ProgressionRule`, rule
for rule and word for word, each with its tests ported case for case. Nothing
on the wire, nothing in the backup: two new localStorage keys, both
preferences about this screen like `lift.perSide`. All three are in `sw.js`'s
`SHELL`, so **bump `CACHE` when any of them changes.**

- **My equipment** (Home → Training settings) is stored under
  `lift.equipmentNotOwned` as what you do *not* have, so an untouched browser
  hides nothing and owning everything removes the key. An exercise with no
  equipment listed always shows. Search narrows before it takes its first 40,
  says "Your equipment · N left out", and offers Show all for that search.
  `my-equipment.test.mjs` fails if `exercises.json` gains an equipment value
  with no switch.
- **A folder is a rotation.** Up next is the routine after the last one started
  from that folder, wrapping round; a named folder lists in that order
  (`createdAt`, names breaking a tie), and the default folder ("My Routines")
  is not a rotation and lists as it always did. Train offers today's up next
  only while today is empty and no coach booked it, and only from a rotation
  someone has started. **This build records a routine only as the session's
  name** -- `toSession` mints fresh exercise ids, unlike iOS's
  `routine:<exercise id>` refs -- so a session came from a routine when its name
  is the routine's and it holds one of the routine's lifts by `name|equipment`.
  That also counts every session started before this build. A coach's session
  (a prescription's `startedSessionId`, or a name a coach's template carries)
  is never one of yours.
- **The next weight** is double progression: every working set at last
  session's top weight reached the routine's `targetReps`, as many of them as
  the routine has straight sets, is up a step; short is the same again; short
  at the same weight two sessions running backs off about 10%. A line with its reason, and "Use",
  which writes the weight into the sets not done. The step is **5 lb**, except
  for a dumbbell lift: up is the next dumbbell the current gym owns (none above:
  the same again) and back off is the heaviest owned at or under 90%
  (`gyms.js`). There is no
  per-set done tick here either, so "not done" is a set still holding the
  routine's own weight, or none. None for a coach's session, a lift logged a
  side at a time, a bodyweight lift, or a first session; off with "Suggest the
  next weight" (`lift.suggestsNextWeight`, stored only when off). **Drop and
  rest-pause sets are not working sets**: the routine asks for `targetSets`
  less the sets its `setKinds` marks, a logged set with a `kind` is not read,
  and "Use" never writes into one -- a drop set keeps its own lighter weight.
  Without that, a routine of four with two drops could never go up.

## Train tools (`warmup.js`, `deload.js`, `personal-bests.js`, `effort.js`, `gyms.js`, `exercise-sort.js`, `split-picks.js`, `tape.js`)

LIFT superproject spec `2026-12-02-train-from-alpha-progression-design.md`.
The rules are dugcanlift-kit's JavaScript references, ported and checked case
for case against the kit's fixtures in `fixtures/` (`warmup-cases.json`,
`deload-cases.json`, `personal-bests-cases.json`, `effort-cases.json`,
`split-picks-cases.json`, `copy-name-cases.json`, `tape-sites.json`), each
pinned by its `.sha256`. **Copy a fixture and its checksum over together; never
edit or regenerate either here.** `splits.json` and `splits.sha256` are the
kit's bytes too, and `cook/copy-name.js` is the kit's file. Numbers print
through `train-numbers.js` (half away from zero on the shortest decimal, never
float noise). Every file here is in `sw.js`'s `SHELL`, so **bump `CACHE`.**

- **Warm-ups.** A set can be a warm-up (the row's Warmup / Working button).
  Stored as `warmup: true`, in the backup as `isWarmup: true` (BACKUP-FORMAT),
  and left out of the next weight, records, estimated maxes, the lighter week
  and the coach's set counts. Under the next-weight line Train suggests a ramp
  from the working weight -- 225 lb is 90, 135, 180 -- loaded from the gym's
  plates, or its dumbbells, and Add puts the sets before the first working
  set. "Suggest warmups" (`lift.suggestsWarmups`).
- **A lighter week.** When at least two lifts with four sessions, one in the
  last 14 days, have not beaten their best in three sessions and they are at
  least half of those lifts, today's Train offers "A lighter week?": Start (7
  days, `lift.deloadWeeks`) or Not now (14 days, `lift.deloadSnoozedUntil`).
  During it the next-weight line reads "Lighter week: 200 lb, 2 sets of 5.
  About 10% under 225 lb." and the sessions inside it are not read by the next
  weight. Never a coach's session. "Suggest a lighter week".
- **New bests** after the day's sessions: heaviest, most reps at a weight, most
  volume, per lift and side, against every earlier day. Worked out when shown,
  never stored, never sent.
- **RIR.** "Show effort as RIR" (`lift.effortScale`) shows and asks for RIR =
  10 − RPE. Only RPE is stored, so the backup and the coach read the same.
- **Gyms** (`lift.gyms`). Each has a name, its equipment, plates and bars, and
  dumbbells (5 to 100 lb by 5 unless changed). The first read builds "My gym"
  from `lift.equipmentNotOwned` and `lift.plateSetup.pounds`, so nothing
  changes for anyone. Train shows "Gym:" once there are two. A day does not
  record its gym. Not in the backup: a preference about this device.
- **Sort** in exercise search: Recent, Most done, A to Z (`lift.exerciseSort`),
  applied before search takes its first 40.
- **The routine editor**: Edit renames a routine, adds and removes exercises
  and sets each target (Effort reads RIR when that is on; blank is null, never
  0). **Arrange** on a folder moves exercises between its routines by drag or
  a Move menu (a moved exercise leaves its superset) and "Copy a routine in"
  copies one from another folder, named by `copy-name.js`.
- **Starter routines by days a week and equipment** (`lift.splitDays`). A split
  fits when the days are in its range and the current gym has everything its
  exercises use. "Nothing ready-made fits that. Show all splits." Mobility and
  runs fit any week.
- **Tape** (Home → Body weight → Tape, `lift.tape`): thirteen sites in inches,
  one reading a day and site, the latest of each and a 90-day line. In the
  backup as `tape`, merged with the device's reading winning; sent to a coach
  as a day's `tm` (SHARE-FORMAT). Shown, never graded. The interop fixture
  `fixtures/tape-share-link.txt` / `tape-share-expected.json` was written once
  by `fixtures/generate-tape-share.mjs` for the other builds to read; never
  regenerate it.

## Set types (`set-types.js`)

Supersets and circuits, drop sets and rest-pause (`coach/PLAN-FORMAT.md` "Set
types"; Coach web's `coach/prescriptions.js` is the reference implementation).
A coach's plan carries them on its exercises (`group`) and prescribed sets
(`kind`), and starting it copies both onto the day.

Your own routines have both too, in the routine's Exercises (tap its name):
"Superset with next" on every exercise but the last, and **"Drop / rest-pause"**
on an exercise of two sets or more, which opens a Straight / Drop / Rest-pause
choice for each set after the first. It is closed until asked for, so the
screen is unchanged for someone who never uses it, and open whenever a set has
a kind, so a kind is never set where it cannot be seen. A routine stores a set
count, not a list of sets (LIFT for Android's shape), so the kinds sit beside
the count: **`setKinds`**, by position, `[null, null, "drop"]` for two straight
sets and then a drop. Index 0 is always null, trailing nulls are trimmed, it is
never longer than `targetSets`, and it is omitted when every set is straight,
so a routine without kinds is stored and backed up byte for byte as before.
The exercise's targets line then names them by number, from 1: "4 x 8 · 185
lb · set 3 drop, set 4 rest-pause" (`routineSetKindsLine`) -- LIFT for
Android's words, separators and numbering, the same on every LIFT build, and
no clause at all when every set is straight. Read leniently (`coach/BACKUP-FORMAT.md`). Starting the routine puts each kind
on the set laid out at that position, so the row reads "70 x 12 drop", and
saving a workout as a routine keeps them -- except for a lift logged a side at
a time, where a position is two sets. LIFT for Android stores the same field
under the same spelling. Nothing reaches the coach: SHARE-FORMAT carries no set
type. `set-types.js` is in `sw.js`'s `SHELL`, so **bump `CACHE` when it
changes.**

## Live session (`live-session.js`, `plates.js`)

A port of LIFT iPhone's live session tools (dugcanlift-lift-ios#58, and its
`SessionRest` for set types), rule for rule and string for string. A live
session is a **mode of a workout on Train**, not a page of its own:

- **Start live session** at the foot of a workout dated today. The card is
  outlined while it is live and says **Live session**, with **End**. A day log
  is complete without ever starting one. One workout is live at a time.
- **Each set gets a done tick.** Ticking starts a rest of **Rest between
  sets** (Home → Training settings; 90 seconds unless changed, 30 to 300 in
  steps of 15, iOS's stepper). No plan format carries a rest, so the setting is
  the only length there is. The next tick starts a fresh rest; unticking or
  deleting the set that started it takes it back; End ends it.
- **The rest follows the round** (`LiftLiveSession.after`, iOS's
  `SessionRest.after`): round by round across a superset or circuit, skipping a
  member that has run out. Inside a round, a tick starts no rest and the banner
  says "Next: Seated Cable Rows"; the round's last tick starts the full rest.
  Otherwise the next set not ticked decides: a drop set is no rest and "Drop
  set next", rest-pause is 15 seconds (fixed). A tick with no rest ends a rest
  still running.
- **The banner** sits at the foot of Train: "Rest" and the time left, with
  −15 / +15 / Skip; then **Rest over** and "Back to Barbell Squat (barbell)",
  in the accent, with Done, and the phone vibrates (`navigator.vibrate`, where
  the browser has it). "Rest over" goes by itself two minutes later.
- **Plate math** (`plates.js`, iOS's `PlateMath`): under each set of a lift on
  a barbell, EZ bar, trap bar or Smith machine, "Per side: 45 · 25", or "Your
  plates make 225 lb, 2 short. Per side: 45 · 45" when the rack cannot make it
  exactly. The fewest plates, then the heaviest, from what is owned -- not
  greedy. **Plates and bars** in Training settings holds the bar weights and
  the pairs of each plate, with "Reset to a standard gym".
- **The screen stays on** while a session is live (**Keep the screen on**, on
  by default), through the same Screen Wake Lock `holdScreenOn` takes for an
  outdoor recording. One lock serves both and is let go only when neither
  wants it (`syncScreenHold`); it is taken back on `visibilitychange`, and a
  session nobody ended stops holding it eight hours after it started.

**Time is an end time.** A rest is stored as `{ startedAt, endsAt }` under
`lift.rest`, and every figure on screen is worked out from `endsAt` and the
clock; the one-second interval only redraws. So a tab brought back from the
background, or reloaded, reads right on its first frame, and a rest over for
more than two minutes is dropped on the way back rather than greeting someone
the next morning.

What differs from iPhone, because this build's platform and data do:

- **No notification and no lock screen.** No permission is asked and nothing is
  pushed: the countdown is on the page, and the vibration and the banner are
  the alert. The banner shows on Train, where iOS's is; the vibration comes
  on whichever tab is up, as iOS's alert sound does inside the app.
- **The tick is not on the set.** iOS's tick is the set's own `completedAt`,
  which it keeps in its backup's `ext` block. This build's backup, CSV and Send
  to Coach write a set field by field and have no such field, so the ticks are
  kept beside the log, under `lift.liveSession`, and go when the session ends.
  Ticking writes nothing to the set: the set is in the log already, exactly as
  Add set or a routine put it there. **Backups, CSV and Send to Coach are
  unchanged.**
- **Pounds only.** This build weighs in pounds (`weightLb`, no unit setting),
  so it keeps the pound rack alone, under `lift.plateSetup.pounds`, in the
  sizes stamped on the plates. iOS's kilogram rack is in `plates.js` so the
  tests are iOS's tests, and is not reached from the screen.
- **A session is a workout, not a day.** This build can hold two workouts on a
  day, so the live one is named by its id. iOS records `liveEndedAt` on the day
  and offers no second start; nothing about a session is recorded here, so an
  ended workout can be started again.

`lift.restSeconds`, `lift.keepScreenOn`, `lift.plateSetup.pounds`,
`lift.liveSession` and `lift.rest` are preferences and screen state about this
device, like `lift.perSide`, and none is in the backup. Shown, never graded:
nothing counts ticks, compares sessions or says how a rest was used.
`live-session.test.mjs` and `plates.test.mjs` are iOS's `RestTimerTests`,
`SessionRestTests`, `PlateMathTests` and the rest setting's tests, case for
case. Both files are in `sw.js`'s `SHELL`, so **bump `CACHE` when either
changes.**

## Recipes from elsewhere (`recipe-import.js`, `recipe-link.js`, `recipe-catalog.js`, `recipes.json`)

Cook → Recipes has three ways in beside **New recipe**: **Browse the
catalogue** and **Paste a recipe**, the iPhone's words and Coach web's, and
**Send recipes from your browser**. None of them reaches any server but this
site's own.

**Paste a recipe** is Coach web's card, word for word, filling this build's
recipe form. Its website sentence is the shared bookmarklet wording ("A recipe
website's address will not work here. Use Send recipes from your browser for a
website instead."), which every build's card says. `recipe-import.js` is the caption half of Coach web's
`coach/recipe-import.js`, the reference, copied unchanged so the two web apps
split the same text the same way; `recipe-import.test.mjs` ports Coach web's
cases and also fails if anything from "Caption reading" to the end of the file
drifts from the deployed `coach/` copy. The JSON-LD half is there too, and reads
a "Send to LIFT" link's blocks (below); nothing in LIFT fetches a page, so its
`recipeFromJsonLd(html)` entry point is carried and never called. **A pasted caption is
edited, not reviewed** -- `parseCaption` only proposes a name, ingredients and
steps, they land in the ordinary form, and Save reads the quantities from the
text as edited, so a wrong split costs an edit and never a number. The name is
the first line or none; a yield is a line that opens with a yield word and
carries a number ("Serves 4"), or none, and with none the Servings field keeps
the form's own 1 and the note under Ingredients says so. Coach web's note ends
"set it before sending"; here it is "before saving".

**Browse the catalogue** is LIFT iPhone's `RecipeCatalogView`: the 622 bundled
recipes, all of them listed by name until a search is typed, one opened with its summary, ingredients, method,
macros, `nutritionNote` and its own `license` and `attribution`, and **Add**
copying it into the library through the same `storeRecipe` the form's Save
uses, ingredient lines parsed by `parseIngredient`. The rules are
`recipe-catalog.js`, tested by `recipe-catalog.test.mjs`. Nothing is re-costed:
a recipe with a stated yield keeps its per-serving figures whatever the count.
`servings: null` is a source that stated no yield; those rows carry whole-dish
totals, the person sets the servings on a stepper (4 to start, 1 to 48), and
only then is anything divided. What is stored is the raw quotient; what is
shown is rounded, half away from zero, never truncated (Beef Pot Pie at 4
reads 225 kcal), and the recipe form shows a stored macro to two places as the
recipe cards do, writing the stored figure back unchanged unless the field is
edited. A copy's `estimated` flag survives a save through the form, macros
edited or not, as `nutritionIsEstimated` does on the iPhone, whose editor never
writes it. The stepper shows for every such recipe, macros
or not, because a library recipe needs a count and a silent 4 would be one
nobody chose -- the iPhone saves 4 without asking when there are no macros to
divide. The credit, the licence and the costing caveat ride on the copy as
`sourceAuthor`, `sourceUrl` and `sourceTranscript` (BACKUP-FORMAT's names), so
they travel in a backup. Search stands in for the iPhone's FTS5 index: every
word must start a word of the name, summary or country, accents and case
ignored, name matches first and then the shorter name; FTS5's stemming is not
reproduced.

`recipes.json` is `dugcanlift-kit/data/recipes.json`, copied byte for byte with
`recipes.sha256`, and `recipe-catalog.test.mjs` hashes it against that checksum.
**Never edit either file here**; copy both over together from the kit, whose
exporter writes them, and bump `CACHE`. At 1 MB it is **not in `SHELL`**: it is
fetched from this site the first time the catalogue opens and then kept by the
service worker cache-first, as `road-food.json` is, so it opens again offline
without making every install download it. `recipe-import.js` and
`recipe-catalog.js` are in `SHELL`, so **bump `CACHE` when either changes.**

**Send recipes from your browser** hands over the kit's "Send to LIFT"
bookmarklet (`dugcanlift-kit/bookmarklet/`, whose README's rules every build
follows). On a recipe page the browser already has open it reads the page's
schema.org JSON-LD and opens `https://www.dugcanlift.com/lift/#r1…`, carrying
the page's address and the raw blocks -- what Safari's share extension hands
LIFT iPhone. The payload is after the `#`, so it never reaches a server, and
nothing here requests the page. The panel offers the link to drag to a
computer's bookmarks bar, the same address to copy into a phone's bookmark, and
says LIFT on iPhone can share from Safari instead. Clicking the link on LIFT's
own page only says to drag it or copy it. **The panel's words, the two link
messages and the form's note are one shared set** that every build uses, LIFT
and Coach, web and apps, with the app's name put in. Change them in all of them
or in none. Two lines are this build's own: the load-failure line, and "Copy the
selected text." for a browser with no clipboard API at all.

On load and on `hashchange`, an `#r1` fragment is **stripped at once** with
`history.replaceState`, so a reload or a shared address never imports it again,
then decoded by `recipe-link.js` -- a port of the kit's `recipe-link.mjs`, on
`DecompressionStream('deflate-raw')`, with the same refusals and the same
512 KiB cap. The blocks go to `recipeFromJsonLdPayload`, the first recipe found
wins, and it **fills the ordinary recipe form**: name, ingredients, steps,
servings only from the page's own yield (with none the form keeps its 1 and the
note says so), and the page's own nutrition, counted as typed so a looked-up
ingredient fills only what the page left blank. **Nothing is saved until
Save.** The page's address is kept as `sourceUrl`, with `sourceAuthor`,
`prepMinutes` and `cookMinutes` when the page has them (BACKUP-FORMAT's names),
so they travel in a backup. A link that will not decode, or carries no recipe,
shows a plain message in Cook and fills nothing.

`bookmarklets.json` and `bookmarklets.sha256` are the kit's, copied byte for
byte; `recipe-link.test.mjs` hashes one against the other, as
`recipe-catalog.test.mjs` does for `recipes.json`. **Never edit either here.**
`fixtures/recipe-link.txt` and `recipe-link-expected.json` are the kit's fixture
pair, a link the bookmarklet itself wrote and what it decodes to; the port is
checked against them under node's own `DecompressionStream`. Never regenerate
them. `recipe-link.js` and `bookmarklets.json` are in `SHELL`, so **bump
`CACHE` when either changes.**

`parseIngredient` in `app.js` is one of four copies of the ingredient parser --
Coach web's `coach/parser.js` and the iOS and Android kits are the others -- and
all four must read the same line the same way. `fixtures/ingredient-lines.json`
is `dugcanlift-kit/data/ingredient-lines.json`, the case table every one of them
is tested against, written by hand from the rules in that repo's
`data/README.md`; `ingredient-parser.test.mjs` runs it and checks the copy
against `ingredient-lines.sha256`. Change a rule there first, then all four
parsers, and copy both files over together; never edit them here.

## The shopping list you can write on (`shopping.js`)

Cook → Shopping holds more than the plan makes: **Add an item** (typed, never
parsed), a **Note** on any line, **Remove** on a line you added, and **Add
ingredients to the list** on every recipe card, with a servings stepper (0.5 at
a time, never under 0.5, starting at the recipe's servings). The rules are
`shopping.js`; the words, the order and the backup shape are the plan's
"Shared details, settled 2026-11-30" (LIFT superproject,
`docs/superpowers/plans/2026-11-29-dough-and-shopping-list.md`), the same in
all six Cook builds. LIFT web has no Scan (spec 1.3).

- **Storage** is `lift.shoppingItems` (`{id, text, note?, addedAt}`) and
  `lift.shoppingNotes` (`{key, text}`, a note on a derived line, by the line's
  key). Ticks stay in `lift.shopping`: an added line's tick is
  `added:<lowercase id>`, so it never ticks a derived line of the same name.
- **One aggregation.** `LiftShopping.aggregate` makes the plan's list and what
  Add ingredients adds, so the two cannot disagree; app.js's
  `buildShoppingList` calls it. An ingredient marked optional is left off, as
  the kit leaves it off.
- **Order**: one list, by lowercased name; on a tie the derived line first,
  then added lines by when they were added.
- **Clear ticks** unticks everything and deletes the ticked added items.
- **Share and Print** are `LiftShopping.listText`, dough.js's
  `shoppingListText` ungrouped, in the screen's order. The screen's amounts use
  the same formatter, so the two never differ.
- **Backup**: `data.shoppingItems` and `data.shoppingNotes`, each left out when
  empty, merged by id and by key with this device's copy winning, junk skipped
  (backup.js, rule 5). Nothing here reaches the link to a coach.

`shopping.js` is in `sw.js`'s `SHELL`, so **bump `CACHE` when it changes.**

**An unparsed line reads once** (kit 1.19.1). Share and Print leave out
unparsed text whose trimmed, case-insensitive value is the line's own name, so
a line that never parsed is not printed twice, and `addedItemText` follows the
same rule: "1 tbsp olive oil" plus a bare "olive oil" reads "olive oil, 1 tbsp"
on the list and when added. A line with no amounts is still its name alone.
Both live in dough.js (`cookTextNewUnparsed`), and the kit's 7-case
`shopping-text-cases.json` pins the first. The screen still lists unparsed text
verbatim, as the native screens do.

## The list by aisle (`cook/aisles.js`, `shopping.js`)

Cook → Shopping groups its lines under ten fixed aisles, in this order:
Produce, Meat & seafood, Dairy & eggs, Bakery, Frozen, Canned & jarred, Pantry,
Spices, Drinks, Other. **Group by aisle** turns it back into the flat list. It
is on unless this device turned it off (`lift.shoppingByAisle`, `'false'` is
off), and it is never in a backup: it is how the screen reads.

- **The rule is the kit's** (kit 1.21.0: `cook/aisles.js`, `LiftAisles`, copied byte for
  byte with `cook/cook-files.sha256`), checked against the kit's hand-written
  `fixtures/aisles-cases.json` through this app's own builder and parser. Never
  edit either here; copy both over together.
- **One place decides a line's aisle**: `shopping.js`. A derived line reads its
  parsed item name, and a can, jar or tin unit on any ingredient that made it
  wins, so "1 can (14 oz) tomatoes" is Canned & jarred. A line no ingredient
  parsed an item for is Other. An added line's text goes through the same
  `parseIngredient` a recipe's line does, then the same rule; no item is Other.
  "Other is fine, a wrong aisle is not."
- **Grouping moves lines and nothing else.** Within an aisle the list keeps
  its order (lowercased name, derived first, then when added); an empty aisle
  has no heading; ticks, amounts, notes, Remove and Clear ticks are unchanged.
- **Share and Print follow the switch**: grouped, one section per aisle with a
  line, headed by its title; off, the flat text as before.

## Cook mode (`cook/cook-mode.js`)

**Cook** on a recipe card opens it one step at a time in large type, with
"Step n of m", Back and Next (the arrow keys, or a sideways swipe), and
**Ingredients**: the lines scaled by a servings stepper that moves by 1, never
under 1, starting at the recipe's own servings (0 or missing reads as 1).
Numbers inside a step's text never scale. A recipe with no steps says "This
recipe has no steps yet." with **Edit**, which opens its form. The rules are
the kit's `LiftCookMode` (kit 1.21.0).

**The screen is held while it is open**, through the one owner LIFT web
already has: `wantsScreen({ recording, live, cooking })` decides, and
`syncScreenHold` holds or lets go. Closing Cook mode between sets never lets a
live session's screen sleep, and the browser's own release when the page is
hidden is taken back by the `visibilitychange` listener while it is still
open. `cook-mode.js`'s own `screen` holder is Coach web's, not used here.

## Tags (`cook/tags.js`)

A recipe can carry tags: the form's **Tags** field (**Add tag**, Enter adds,
the field stops at 40 characters, suggestions from the tags other recipes
use), and a chip row over the list: **All**, then each tag in use, most-used
first. One chip at a time, not remembered, cleared with the search on a section
change; a chip whose last recipe went falls back to All. The list shows a
recipe that matches the search text **and** the chip. The rules are the kit's
`LiftRecipeTags` (kit 1.21.0).

- **Stored** on the recipe as `tags`, an array, and **no key at all when
  empty** (`storeRecipe`). Deleting a recipe deletes its tags with it.
- **Backup** (`backup.js`, rule 6): `tags` on each recipe, omitted when empty,
  read leniently, and unioned on restore ignoring case -- a recipe already here
  keeps its spellings and gains the file's others. Nothing is ever removed.
- **Never** in Send to Coach, a total, an amount or the shopping list.

## Import from a photo (`ocr/`)

**Import from a photo**, beside Paste a recipe, reads up to four pictures in
the order the file picker gives them and puts their text in the paste box,
replacing it as a paste does. It says "Reading the photo…" while it reads,
then "Check the numbers. A photo can misread them." or "Couldn't read any text
in that photo. Try a clearer or closer one." Nothing is saved: Read it, the
split and Save are the paste flow's, and `parseIngredient` reads every number
from the text as finally edited. The pictures are held in the page's memory
while read, and never stored, backed up or sent.

- **The reader is vendored, in `ocr/`**: the kit's `ocr/web/` files at 1.21.0
  (Tesseract.js 7.0.0, its worker, all three LSTM WebAssembly cores -- plain,
  SIMD and relaxed SIMD, of which the browser fetches the one it can run --
  `tessdata_fast` English and `photo-text.js`), and the data's licence, byte
  for byte with the kit's `ocr-files.sha256`; `VENDOR.md` says where each came
  from. Never edit one here, and never take one from npm: copy the folder and
  the manifest over together. 13.8 MB here; about 6 MB on first use.
- **Same origin only.** `LiftPhotoText.configure({ base: '/lift/ocr/' })`
  points the worker, the cores and the language data at this site
  (`workerOptions`: no blob worker, no Tesseract cache);
  `photo-import.test.mjs` pins that no CDN default can be used. The no-network
  guard exempts the vendored library files by their pinned hashes and nothing
  else.
- **Loaded on the first pick, never before.** Only `ocr/photo-text.js` is in
  `sw.js`'s `SHELL`. The rest is cached the first time it is used, in
  `lift-ocr-assets-<first 8 hex of the SIMD core's sha256>`, which a shell
  bump keeps and a new reader replaces; offline before first use, a missing
  file is a 404 and the box shows the failure line.

## Day totals in the plan (`plan-day-totals.js`)

Under each day's heading, Cook → Plan shows that day's calories, protein, carbs
and fat, against the goal Home reads when one is set:

```
1640 of 1748 kcal · from 3 of 4 meals
Protein 120 of 160 g · Carbs 150 of 167 g · Fat 55 of 49 g
```

The rule is `LiftPlanTotals.lines`, a port of the kit's
`data/plan-day-totals-reference.mjs` (LiftCore's and the Kotlin kit's
`PlanDayTotals`); spec: LIFT superproject,
`docs/superpowers/specs/2026-11-30-plan-day-totals-design.md`.
`fixtures/plan-day-totals-cases.json` and its `.sha256` are the kit's bytes,
run case for case by `plan-day-totals.test.mjs`. Never edit either here.

- **A meal's figures** are `mealFigures`: the per-gram snapshot times
  `amountGrams` for a meal planned by weight (which arrives in a backup from
  LIFT iPhone or Android), otherwise the per-serving snapshot times servings.
  The plan row's calories read the same function, which fixed a row that
  ignored grams. Nothing is re-derived from ingredients.
- **A meal without nutrition is never zero.** A missing snapshot, or one whose
  four macros are all 0 ("macros not set"; fiber does not count), is left out
  of the sums and the first line says "from N of M meals". A day with no
  covered meal has no lines at all.
- **The goal is `goal`**, null until the calculator saves one, so there is no
  placeholder to show; a goal of 0 calories is no goal, and the lines read
  totals only.
- **Numbers** are summed unrounded and rounded once, last, by dough.js's
  `doughRoundText` (half away from zero on the shortest decimal string), with
  no digit grouping. No colour, bar or warning: the text says the numbers.
- Each " · " clause is a no-wrap span, so a phone-width card wraps between
  clauses and never inside a number. Nothing is stored and nothing is sent.

`plan-day-totals.js` is in `sw.js`'s `SHELL`, so **bump `CACHE` when it
changes.**

## Cook week tools (`fill-input.js`, `plan-move.js`, `duplicate.js`, `cook/fill-week.js`, `cook/copy-name.js`)

Spec: LIFT superproject,
`docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md`.
`cook/fill-week.js` and `cook/copy-name.js` are the kit's files (kit 1.22.0) byte for byte,
with `cook/cook-files.sha256`; `fixtures/fill-week-cases.json` and
`copy-name-cases.json`, with their `.sha256`, are the kit's and are run case
for case. Never edit any of them here: copy them over together.

- **Fill my week** (top of Cook → Plan). The search and its summary are the
  kit's `LiftFillWeek`; `fill-input.js` only says how this build's plan,
  recipes and goal reach it (`mealFigures` for what is already planned). Off,
  with a line saying why, without a goal (or 0 calories) or without a recipe
  that has macros. Only empty meals are filled. The review shows each day's
  lines as `LiftPlanTotals.lines` would read them once booked, with servings,
  Change and Remove per suggestion. **Nothing is booked until Add**, which
  books every suggestion left in one save. Nothing grades a day: no "best",
  no percentage, no color. The Meals to fill toggles are remembered on this
  device under `lift.fillWeekSlots`, which is not a `KEY`, so never in a
  backup.
- **Move** a planned meal: a **Move** chip on every meal not yet logged opens a
  day and meal picker (keyboard and screen reader path), and on a desktop the
  meal can be dragged onto another slot (type `application/x-dugcanlift-meal`;
  the slot under it is outlined in the accent). A move keeps the meal's id,
  servings and snapshot and lands beside what the slot holds; the live region
  says "Moved Turkey chili to Fri, Dec 4, lunch." A logged meal does not move.
- **Add all to the list**: with a tag chip selected, every recipe shown (the
  chip and the search both apply) goes onto the shopping list at its own
  servings stepper, as one aggregate of added lines -- `LiftShopping.addedItems`,
  which Add ingredients now uses too, so the two cannot disagree. Added lines
  never merge with what is already there. A recipe with no ingredients says so
  and adds nothing.
- **Duplicate** a recipe (beside Share and Print; opens the copy's form) or a
  routine (asks for the name first; says when the copy joins a named folder's
  rotation). Names are the kit's `LiftCopyName` ("Roast turkey copy", "copy
  2"). A copy is a deep clone with a new id and a new `importedAt` /
  `createdAt`; a routine's exercises go through `LiftRoutines.copyOf`, keeping
  supersets, set kinds and sides. Nothing that names the original by id
  (planned meals, the list, logged workouts) comes along.

All five files are in `sw.js`'s `SHELL`, so **bump `CACHE` when one changes.**

## Watch import (`watch-scan.js`)

`watch-scan.js` reads food logs off an Apple Watch by QR code. The watch has
no other way to reach this browser: WatchConnectivity only ever talks to a
paired iPhone, and LIFT has no backend. A QR code is the only transport
available to a watch app with no network link of its own and no shared
identifiers with this app's food data.

Decoding happens entirely in the browser — nothing is uploaded, and no
request leaves the device — the same property share links already have.
Large exports split across multiple codes; `watch-scan.js` reassembles them
out of scan order, rejecting a partial or mixed-export set rather than
silently importing a broken log.

`jsqr.js` is vendored rather than loaded from a CDN because the PWA is
offline-capable, and a scanner that stops working the moment there is no
signal would defeat the point of scanning a watch log at the gym.

Both `jsqr.js` and `watch-scan.js` are in `sw.js`'s `SHELL` list so they are
available offline. **Bump `sw.js`'s `CACHE` name whenever either file
changes** — otherwise browsers keep serving the old cached copy and a fix
never reaches anyone who already installed the app.

`app.js` publishes a handful of things to `window` at the very end of the
file (`Object.assign(window, { KEY, uid, dateKey, addFoodEntries, goToFoodDate })`)
specifically for `watch-scan.js` to use. This is necessary because
`watch-scan.js` loads as a separate `<script>` rather than more lines added
to `app.js`, and top-level `const`/`let` declarations in a classic script
never become properties of `window` on their own — only an explicit
assignment does that.

Note that `food` itself is never published by value — it is a `let` app.js
can rebind, and a snapshot taken once at load time would go stale the moment
that happened, while `watch-scan.js` kept writing into the abandoned array.
`addFoodEntries` closes over the live binding and does the whole write
(push, save, render) itself instead.

## Road Food (`road-food.js`, `road-food.json`)

Macro-friendly picks at fast-food chains and gas stations, ranked against what
is left of today. The rules -- fits at or under what is left, a separate "A
little over" group up to 10% over, protein per 100 kcal, lower sodium on a tie,
no-goal mode, six-month staleness -- are in `road-food.js` and tested by
`road-food.test.mjs`. What is left comes from `remainingFor(day)` in `app.js`,
the same function Home and Food use for "kcal left".

Each chain carries two dates. `checkedOn` is the day a person read its chart;
`publishedOn` is the date **the document states about itself**, optional and
only as precise as the document is -- `"2021-03-29"` where Whataburger's chart
says "as of March 29, 2021", `"2022-11"` where Burger King's says only
"NOVEMBER 2022". Both are on screen ("Published Nov 2022 · checked Sep 23,
2026"), because what a chain published and when someone read it are different
facts. The staleness warning keys off `publishedOn` when a chain has one and
`checkedOn` when it does not, still at six calendar months, and says which
chart is old: "These numbers are from the chain's chart dated Nov 2022." A
chain with no `publishedOn` reads exactly as it did before the field existed.

`road-food.json` is the curated file from `dugcanlift-kit/data/road-food.json`,
copied here unchanged. It is fetched when Road Food first opens and then kept by
the service worker, cache-first -- so **replacing it needs a `CACHE` bump in
`sw.js`**, or installed copies keep the old menus. It is deliberately not in
`SHELL`: install would fail outright while the file is absent.

`road-food.sha256` is the kit's checksum of those bytes, copied across with the
JSON, and `road-food.test.mjs` hashes the file and asserts it matches. That is
the only thing standing between this copy and the four others: the shape checks
pass just as happily on a copy three chains behind, so nothing else here would
ever say the file had fallen behind.

**When that test fails**, copy `road-food.json` *and* `road-food.sha256` from
`dugcanlift-kit/data/` together, and bump `CACHE` in `sw.js`. Never edit either
file here, and never re-write the checksum by hand to make the test pass -- the
kit writes it (`node data/validate-road-food.mjs --write-checksum`) and the
other four app repos pin the same one, so a hand-written hash only moves the
failure somewhere further away.

`fixtures/road-food-sample.json` is a hand-made fixture with fake names ("Sample
Burger Co") for development only; it is excluded from the Jekyll build. It is
shared too -- `dugcanlift-lift`'s debug asset, `lift-ios`'s `Tests/Fixtures`
copy and the inline copy in `RoadFoodSample.swift` are meant to be these exact
bytes -- so `road-food-sample.sha256` pins it the same way. Changing the fixture
means changing it in all three repos and re-writing all three checksums:

```sh
shasum -a 256 lift/fixtures/road-food-sample.json | cut -d' ' -f1 > lift/fixtures/road-food-sample.sha256
```

Rules may be plain strings (every chain) or `{ "text", "kinds": [...] }`,
matched against a chain's optional `kind`; the gas-station screen shows only
rules whose kinds include `"snacks"`. No location of any kind: you pick the
chain. Recently used chains are kept on this device under `lift.roadRecent`,
not in the backup.

### A coach's picks

A plan link can carry `rf`, a flat list of Road Food item ids a coach is happy
with (`coach/PLAN-FORMAT.md` "Road picks"). They are stored under
`lift.roadPicks` with the coach's name, replaced whole by the next plan that
carries any; a plan with no `rf` says nothing about picks rather than
retracting them, because that is also what every older Coach and every "here
is a recipe" send looks like. Clearing them is done here, on the Road Food
screen.

What they do is **sort to the top of the list they are in, marked**
(`withPicks` in `road-food.js`). Nothing else moves: the same items fit, in
the same order among themselves, and an item more than 10% over what is left
stays hidden whether or not it was picked -- the pick is about the food, and
what is left of the day is your own arithmetic. A pick whose item this build's
`road-food.json` does not have is **skipped silently**: an item withdrawn since
the plan was sent is not a broken row, and it reappears if the item does.

Shown, never targeted, like saturated fat and the imbalance figure: a label in
words, no colour, no score, and nothing anywhere about what you ate instead.

## Training as CSV (`workout-csv.js`)

Home -> Your data -> "Import from Strong, Hevy or FitNotes" and "Export
training as a spreadsheet (CSV)". A port of LIFT iOS's `WorkoutCSV` (lift-ios
#63), in the same words; `workout-csv.test.mjs` ports `WorkoutCSVTests` against
the iPhone's own fixtures, `fixtures/csv-*.csv`, copied byte for byte. **Never
regenerate them here.**

**None of the three apps publishes its export format**, so the reader is strict:
a file it can't place is refused, never half-read. Strong's semicolon layout says
`Weight (kg)`; its comma layout names no unit, so the import panel asks and builds
nothing until it is answered. `W` is a warm-up, `D` and `F` working sets, `Note`
and `Rest Timer` rows not sets. Hevy says its unit in the header; FitNotes on every
row, and its category becomes `primaryMuscle` on the exercise (except Cardio),
which Muscles this week reads. Numbers are digits and a point only; times carry no
zone and are read as local.

**Pounds on the way in**, because every weight LIFT web stores is pounds: a pound
figure is kept exactly, a kilogram one converted (`2.2046226218`) to two
decimals. **Blank stays blank**: a column a set did not use -- empty, or the 0
these apps write there -- is not recorded. **A day LIFT already has training on
is left alone and counted**, never merged into, which also makes a second import
of the same file add nothing. Two workouts on one day become one.

The export is built in the browser and saved as a file: one row per set, always
in kilograms (the file is the same shape on every build), with blanks left
blank. Nothing is sent anywhere.
## Progress: your year, muscles this week, body weight, photos (`progress.js`)

A port of LIFT iOS's `ProgressRules.swift` and `ProgressPhotoStore` (lift-ios
#60), in the same words; `progress.test.mjs` ports their tests case for case.
**Counting, never grading**: an empty week is a column of empty squares, and
"No sets yet" lists muscles with nothing said about them.

- **Your year** (Train) is every day of the last 53 weeks as a square, its
  level from that day's working sets in fixed steps (1-9, 10-19, 20 or more),
  so a day reads the same next month. A warmup is not a working set; a drop or
  rest-pause set is. Days after today draw as nothing, never as rest days. The
  week starts on the reader's first weekday (`Intl.Locale` week info), Monday
  where the browser cannot say.
- **Muscles this week** (Train) counts working sets per primary muscle over the
  calendar week holding today. The muscle comes from the logged exercise if it
  carries one, then from `exercises.json` by name and equipment, then by name
  alone -- the key is case-blind, because LIFT web stores the library's
  "barbell" as "Barbell". What can't be placed is counted and said, never
  guessed. A list with bars, not a body drawing: a drawing needs artwork LIFT
  can license.
- **Body weight** (Home) is the `weights` map -- one weigh-in a day, in pounds
  -- that the calculator already wrote and backups and Send to Coach already
  carry, so logging again today replaces today's. The chart is the last 90 days
  on a time axis, fitted to the weights rather than starting at zero. The goal
  is `lift.bodyWeightGoalLb`, a preference like `lift.perSide`, not in the
  backup; none is no key.
- **Progress photos** (Home -> Body weight -> Photos) are in this browser's
  IndexedDB (`lift-photos`), **never in localStorage, never in a backup file,
  never in a link to a coach**: a photo is megabytes, and a backup that quietly
  grew by a gigabyte of pictures is one nobody can move. Picked with a plain
  `<input type="file" accept="image/*">`, which on a phone also offers the
  camera; the page asks for no permission. Each is redrawn onto a canvas at no
  more than 2048 px on its long side and kept as a JPEG, which leaves every
  byte of the original's metadata behind, location included. The screen says
  in its own words that photos stay in this browser. A before/after view lays
  one over the other with a slider.

## Street maps (`map/`)

A run's route is drawn over streets when the person has downloaded the streets
around it, and as the plain canvas line otherwise. Nothing is asked of any
server while a map is on screen: tiles come from Cache Storage, and the styles,
fonts and library from this site. The one request is the download the person
starts in Home -> Maps, to OpenFreeMap, from `map.js`'s marked download section
and nowhere else.

**`lift/map/` is dugcanlift-kit's `map/` folder at tag 1.18.1, copied byte for byte** -- the
kit's `web/` files (`map.js`, `maplibre-gl.js`, `maplibre-gl.css`,
`LICENSE-maplibre.txt`, `VENDOR.md`) flattened into `lift/map/`, where `map.js`
looks for its stylesheet, styles and fonts, beside `style-light.json`,
`style-dark.json`, `tile-size-sample.json` (the measured tile sizes behind
`typicalBytes`, evidence only: nothing loads it), `fonts/` (all 256 glyph ranges, 251 of them empty files: a
map may ask for any) and `map-files.sha256`. `map.test.mjs` hashes every file
against the manifest, so a file edited here, or a copy taken without the
manifest, fails. **Never edit a file in `lift/map/`**, and never re-write the
manifest by hand: change it in the kit, run `node map/write-checksum.mjs`
there, and copy the folder over with the manifest. Coach web carries the same
files.

- **MapLibre GL JS 5.24.0** is a classic script (6.x is ES modules only, which
  needs a dynamic `import(`). It is 1 MB (275 KB gzipped), so it is **not a
  startup script** and not in the install bundle: `app.js` adds the tag the first time a route is drawn with a
  finished area in the store (`loadMapEngine`), and until it arrives, and for
  good with no WebGL, the route is the plain line. `map.js` (38 KB) is the only
  map script in `index.html`. The library's worker is built from a Blob inside
  it, so it requests nothing; if a Content-Security-Policy is ever added it
  needs `worker-src blob:`.
- **The no-network rule**: no `lift/*.js` other than `jsqr.js` may contain
  `openfreemap` or a `fetch(` of an absolute address. `lift/map/map.js` may, and
  the vendored `maplibre-gl.js` (which contains `fetch(` and `XMLHttpRequest`)
  is exempt **by its pinned hash**, from `VENDOR.md`, and nothing else in the
  folder is: any other script there fails `map.test.mjs`. That is also why the
  credits links to OpenFreeMap and OpenStreetMap are written in `index.html`.
- **What an update keeps.** Tiles are in the Cache Storage cache
  `lift-map-tiles`, which `sw.js` never writes. The engine and the glyph ranges
  (1 MB and up to 256 small files) are **not in `SHELL`**: one 404 there would
  fail the whole install, and every install would pay for files most people
  never use. `sw.js` serves `/lift/map/*` that is not in the shell cache-first
  from a map-owned cache, `lift-map-assets-<first 8 hex of the engine's
  sha256>`, filled the first time a map asks and kept across shell bumps; a
  miss while offline is a 404, never the shell page. A new engine is a new
  cache name, and `cachesToDelete` prunes the old one. `SHELL` holds `map.js`,
  the css, the two styles and the licence texts. **Cache Storage is per
  origin and www.dugcanlift.com also serves `/coach/`**, so an update deletes
  only `lift-` caches (old shells and old asset caches): never `lift-map-tiles`,
  never anything of Coach's. `map.test.mjs` runs all of it through the real
  `sw.js`. The area index is `lift.mapAreas` in localStorage; neither it nor a
  tile is in a backup. Bump `CACHE` for any change to the shell's map files, and
  update `MAP_ASSETS` in `sw.js` when the engine changes (the test says if they
  disagree).
- **Home -> Maps** lists the areas (size, date) with **Update** and **Delete**,
  an unfinished one with **Try again**, and **Download streets around here**
  (the browser asks where you are only on that tap) and **...around your last
  run**. The words are `LiftMap.copy`'s, LIFT iPhone's. Update downloads the
  area again and removes the old one only once the new one has finished.
- **Licenses** are under Maps -> Credits and licenses: OpenStreetMap (ODbL
  1.0), OpenFreeMap, MapLibre GL JS (BSD-3-Clause, `map/LICENSE-maplibre.txt`)
  and Noto Sans (OFL 1.1, `map/fonts/OFL.txt`); `NOTICE` carries them too.
