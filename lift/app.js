/* LIFT — nutrition and training tracker.
 *
 * Storage mirrors the Android app's JSON schema exactly, so a log can move
 * between the two later without a conversion step.
 */

/* index.html's own words, in the reader's language (i18n.js), before anything
 * below puts a recipe, a note or a name on the page. Everything this file
 * writes goes through t() and tn() as it is drawn. */
if (typeof LiftI18n !== 'undefined') LiftI18n.translatePage(document.body);

/* ---------------- storage ---------------- */

const KEY = { goal: 'lift.goal', food: 'lift.food', workouts: 'lift.workouts', settings: 'lift.settings', steps: 'lift.steps',
              coach: 'lift.coach', profile: 'lift.profile', weights: 'lift.weights',
              ext: 'lift.ext', unknownData: 'lift.unknownData',
              recipes: 'lift.recipes', plan: 'lift.plan', shopping: 'lift.shopping',
              training: 'lift.training', templates: 'lift.templates',
              routines: 'lift.routines', outdoor: 'lift.outdoor', recording: 'lift.recording',
              perSide: 'lift.perSide', roadRecent: 'lift.roadRecent',
              roadPicks: 'lift.roadPicks', bodyWeightGoal: 'lift.bodyWeightGoalLb',
              shoppingItems: 'lift.shoppingItems', shoppingNotes: 'lift.shoppingNotes',
              rememberedBarcodes: 'lift.rememberedBarcodes' };

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    // A corrupt value shouldn't wipe the screen on launch.
    console.warn('could not read', key, e);
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    alert(t('Could not save — device storage may be full.'));
  }
}

let goal = load(KEY.goal, null);
let food = load(KEY.food, []);
let workouts = load(KEY.workouts, []);
let settings = load(KEY.settings, { focus: 'BODYBUILDING' });
// Keyed by date, e.g. { '2026-08-09': 4200 }. Entered by hand — see renderSteps
// for why this can't read from Health Connect / HealthKit like the native apps.
let steps = load(KEY.steps, {});
// COOK. Recipes and the week's plan; the shopping list is derived from them
// rather than stored, so only the tick-offs persist.
let recipes = load(KEY.recipes, []);
let plan = load(KEY.plan, []);
/* Sessions a coach has prescribed, by date. Kept apart from `workouts`, which
 * is what actually happened — a plan and a log are different claims, and
 * merging them would lose the ability to say whether the week was followed. */
let training = load(KEY.training, []);
/* Workout templates a coach has sent without booking a day for them. Yours to
 * start whenever; a prescription in `training` is for a named date. */
let templates = load(KEY.templates, []);
/* Your own routines, in LIFT for Android's shape (see routines.js). Before this
 * build had routines, an Android backup's `routines` section was kept aside as
 * an unknown section so a re-save would not lose it. The first run of this
 * build adopts them, so a restore done months ago still turns up. */
let routines = load(KEY.routines, null);
if (!Array.isArray(routines)) {
  const kept = load(KEY.unknownData, {});
  routines = Array.isArray(kept.routines) ? kept.routines.filter((r) => r && Array.isArray(r.exercises)) : [];
  if (kept.routines !== undefined) {
    delete kept.routines;
    save(KEY.unknownData, kept);
  }
  save(KEY.routines, routines);
}
/* Foods entered once against a barcode (remembered.js). A phone backup restored
 * before this build had them was kept aside as an unknown section; adopt it. */
let rememberedBarcodes = LiftRemembered.rows(load(KEY.rememberedBarcodes, []));
{
  const kept = load(KEY.unknownData, {});
  if (kept.rememberedBarcodes !== undefined) {
    rememberedBarcodes = LiftRemembered.merge(rememberedBarcodes, LiftRemembered.rows(kept.rememberedBarcodes));
    delete kept.rememberedBarcodes;
    save(KEY.rememberedBarcodes, rememberedBarcodes);
    save(KEY.unknownData, kept);
  }
}
/* Finished runs, walks and hikes, routes stored compactly (see outdoor.js). A
 * recording in progress lives apart under KEY.recording, written on every kept
 * fix, so a reload or a crash mid-run keeps the route so far. */
let outdoor = load(KEY.outdoor, []);
let shoppingTicks = load(KEY.shopping, []);
/* What the shopping list holds beyond the plan (shopping.js): items a person
 * added, {id, text, note?, addedAt}, and notes on derived lines, {key, text}.
 * Both stay until the person removes them; a plan change never touches them. */
let shoppingItems = load(KEY.shoppingItems, []);
if (!Array.isArray(shoppingItems)) shoppingItems = [];
let shoppingNotes = load(KEY.shoppingNotes, []);
if (!Array.isArray(shoppingNotes)) shoppingNotes = [];
// Who to send logs to, and who they are from. See "send to coach" below.
let coach = load(KEY.coach, { email: '', you: '', id: '', weeks: 8, itemised: false });
// The calculator's inputs, kept so a coach gets more than a bare calorie
// number, and so a saved weight becomes a real datapoint on a real date.
let profile = load(KEY.profile, null);
let weights = load(KEY.weights, {});
/* Which exercises are logged left and right separately, by `matchKey`. The
 * choice, not the sets: a set carries its own side (see sides.js), and an
 * exercise with none is an exercise logged the way it always was.
 *
 * Deliberately not in the backup. It is a preference about this device's
 * screen, not a record of training, and inventing a section the other two
 * clients do not write would put a name in a shared format that nothing else
 * agrees on. A restored log still shows its sides, because the sets carry
 * them -- see perSideOn. */
let perSide = load(KEY.perSide, {});

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

/* ---------------- dates ---------------- */

const dateKey = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const todayKey = () => dateKey(new Date());

function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return dateKey(dt);
}

function dateLabel(key) {
  if (key === todayKey()) return t('Today');
  if (key === shiftDate(todayKey(), -1)) return t('Yesterday');
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()), { weekday: 'short', month: 'short', day: 'numeric' });
}

function shortLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()), { month: 'short', day: 'numeric' });
}

const lastNDays = (n) => Array.from({ length: n }, (_, i) => shiftDate(todayKey(), -(n - 1 - i)));

/* ---------------- macro maths (matches dugcanlift.com) ---------------- */

const ACTIVITY = [
  [t('Sedentary'), 1.2], [tc('Light', 'activity level'), 1.375], [t('Moderate'), 1.55], [t('Active'), 1.725], [t('Very Active'), 1.9]
];
const GOALS = [[t('Lose Weight'), -500], [t('Maintain'), 0], [t('Gain Weight'), 300]];
const PROTEIN = [['0.7 g/lb', 0.7], ['0.8 g/lb', 0.8], ['1.0 g/lb', 1.0]];
const FAT = [['20%', 0.20], ['25%', 0.25], ['30%', 0.30], ['35%', 0.35]];
const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
const MEAL_LABEL = { BREAKFAST: t('Breakfast'), LUNCH: t('Lunch'), DINNER: t('Dinner'), SNACK: t('Snack') };

/* Training focus.
 *
 * Focus used to be nothing but a field-visibility switch, and Bodybuilding and
 * Powerlifting carried identical flags -- so picking between the two most
 * likely options changed nothing whatsoever. It now also decides what a set
 * starts at, which number summarises a session, and what the progress chart
 * plots, because those are the things that actually differ between a hypertrophy
 * block and a strength block. The flags stay because they still matter: an
 * endurance set has no business asking for reps.
 *
 * `defaultReps` seeds the FIRST set of an exercise only. Every set after it
 * copies the one before, which is a better guess than any constant.
 *
 * Nothing here changes what is STORED. Every set keeps every field it was
 * given, so switching focus -- or opening a log on a device set to another
 * focus -- never drops data, only stops asking for it. */
const FOCUS = {
  BODYBUILDING: {
    label: t('Bodybuilding'),
    weight: 1, reps: 1, rpe: 1, time: 0, dist: 0,
    defaultReps: 10, summary: 'volume', chart: 'volume',
  },
  POWERLIFTING: {
    label: t('Powerlifting'),
    weight: 1, reps: 1, rpe: 1, time: 0, dist: 0,
    defaultReps: 5, summary: 'topSet', chart: 'strength',
  },
  CROSSFIT: {
    label: 'CrossFit',
    weight: 1, reps: 1, rpe: 0, time: 1, dist: 0,
    defaultReps: null, summary: 'work', chart: 'work',
  },
  HYROX: {
    label: 'Hyrox',
    weight: 1, reps: 1, rpe: 0, time: 1, dist: 1,
    defaultReps: null, summary: 'distance', chart: 'pace',
  },
  ENDURANCE: {
    label: t('Endurance'),
    weight: 0, reps: 0, rpe: 1, time: 1, dist: 1,
    defaultReps: null, summary: 'distance', chart: 'pace',
  },
  EVERYTHING: {
    label: t('Everything'),
    weight: 1, reps: 1, rpe: 1, time: 1, dist: 1,
    defaultReps: 8, summary: 'volume', chart: 'strength',
  },
};

const currentFocus = () => FOCUS[settings.focus] || FOCUS.BODYBUILDING;

function calculateMacros(sex, age, weightLb, heightIn, activity, goalAdjust, proteinPerLb, fatPct) {
  const kg = weightLb * 0.453592;
  const cm = heightIn * 2.54;
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161);
  const calories = Math.round(bmr * activity + goalAdjust);
  const proteinG = Math.round(proteinPerLb * weightLb);
  const fatG = Math.round((calories * fatPct) / 9);
  // Carbs use the ROUNDED fat grams, exactly as the website does.
  const carbsG = Math.round(Math.max(calories - proteinG * 4 - fatG * 9, 0) / 4);
  const fiberG = Math.round((calories / 1000) * 14);
  return { calories, proteinG, fatG, carbsG, fiberG };
}

/* ---------------- totals ---------------- */

const entriesFor = (day) => food.filter((e) => e.date === day)
  .sort((a, b) => (a.loggedAt || 0) - (b.loggedAt || 0));

const sessionsFor = (day) => workouts.filter((w) => w.date === day);

const mul = (e, field) => Math.round((e[field] || 0) * (e.servings || 1));

function totals(list) {
  return list.reduce((acc, e) => ({
    calories: acc.calories + mul(e, 'calories'),
    proteinG: acc.proteinG + mul(e, 'proteinG'),
    fatG:     acc.fatG     + mul(e, 'fatG'),
    carbsG:   acc.carbsG   + mul(e, 'carbsG'),
    fiberG:   acc.fiberG   + mul(e, 'fiberG'),
  }), { calories: 0, proteinG: 0, fatG: 0, carbsG: 0, fiberG: 0 });
}

/* What is left of the goal on a day: the "kcal left" Home and Food show, and
 * what Road Food ranks against. One place, so the three can never disagree.
 * Negative when the day is over. Null with no goal set. */
function remainingFor(day) {
  if (!goal) return null;
  const eaten = totals(entriesFor(day));
  return {
    calories: goal.calories - eaten.calories,
    proteinG: (goal.proteinG || 0) - eaten.proteinG,
    eaten,
  };
}

/* Saturated fat, sugar and sodium for a day, under the macros: plain rows, no
 * bars, because there is no goal to draw one against. Each row says how many of
 * the day's foods it covers when that is not all of them -- a partial total is
 * a floor, not the day. Nothing at all when no food recorded any. */
function nutrientRows(parent, entries) {
  const rows = LiftNutrients.dayRows(entries);
  if (!rows.length) return;
  const box = el('div', 'nutrients');
  rows.forEach((r) => statline(box, r.label, r.value));
  parent.appendChild(box);
}

const sessionVolume = (s) => (s.exercises || []).reduce((t, ex) =>
  t + (ex.sets || []).reduce((u, st) => u + ((st.weightLb || 0) * (st.reps || 0)), 0), 0);

const sessionSets = (s) => (s.exercises || []).reduce((t, ex) => t + (ex.sets || []).length, 0);

const allSets = (s) => (s.exercises || []).flatMap((ex) => ex.sets || []);
const sessionSeconds = (s) => allSets(s).reduce((t, st) => t + (st.durationSec || 0), 0);
const sessionMetres = (s) => allSets(s).reduce((t, st) => t + (st.distanceMeters || 0), 0);

/** The heaviest set that also has reps -- "315 x 3" is the number a strength
 *  session is remembered by, and a weight with no reps is not a set. */
function topSet(s) {
  return allSets(s)
    .filter((st) => st.weightLb != null && st.reps > 0)
    .sort((a, b) => b.weightLb - a.weightLb)[0] || null;
}

/** mm:ss, or h:mm:ss once it runs past an hour. */
function clock(seconds) {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Metres are the stored unit; km reads better past a kilometre. */
function distanceLabel(metres) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres)} m`;
}

/* What one line under the workout name should say. Volume is the wrong answer
 * for four of the six focuses: a Hyrox session's number is metres and minutes,
 * and a top single is the point of a powerlifting day. Each branch falls back
 * to plain set count when the session holds nothing of that kind, so an
 * endurance focus with a stray weighted set never renders "0 m". */
function focusSummary(session, f) {
  const sets = sessionSets(session);
  const count = tn('{count} set', '{count} sets', sets);

  if (f.summary === 'topSet') {
    const best = topSet(session);
    return best ? t('{count} - top {weight} x {reps}', { count, weight: best.weightLb, reps: best.reps }) : count;
  }
  if (f.summary === 'work') {
    const seconds = sessionSeconds(session);
    return seconds ? t('{count} - {time} working', { count, time: clock(seconds) }) : count;
  }
  if (f.summary === 'distance') {
    const metres = sessionMetres(session);
    const seconds = sessionSeconds(session);
    const parts = [count];
    if (metres) parts.push(distanceLabel(metres));
    if (seconds) parts.push(clock(seconds));
    return parts.join(' - ');
  }
  const volume = sessionVolume(session);
  return volume ? t('{count} - {volume} lb volume', { count, volume: Math.round(volume) }) : count;
}

function mealOf(entry) {
  if (entry.meal && MEALS.includes(entry.meal)) return entry.meal;
  const h = entry.loggedAt ? new Date(entry.loggedAt).getHours() : 12;
  if (h < 11) return 'BREAKFAST';
  if (h < 15) return 'LUNCH';
  if (h < 21) return 'DINNER';
  return 'SNACK';
}

const matchKey = (name, equipment) => `${(name || '').trim()}|${(equipment || '').trim()}`.toLowerCase();

/* ---------------- left and right ----------------
 *
 * The rules are in sides.js so node tests them; this is where the app asks.
 * A set with no side is both, and always was, so nothing logged before this
 * is touched, rewritten or asked about on load. */

const perSideKey = (ex) => matchKey(ex.name, ex.equipment);

/**
 * Whether this exercise logs left and right separately. The lifter's own
 * choice wins; with none made, an exercise that already has sided sets keeps
 * showing them (a restored backup arrives that way), and a name that reads
 * unilateral is pre-ticked. Everything else is off, and off is the app as it
 * has always been.
 */
function perSideOn(ex) {
  const stored = perSide[perSideKey(ex)];
  if (typeof stored === 'boolean') return stored;
  return LiftSides.anySided(ex.sets || []) || LiftSides.looksUnilateral(ex.name);
}

function setPerSide(ex, on) {
  perSide[perSideKey(ex)] = on;
  save(KEY.perSide, perSide);
}

/* Which side the next set goes on, until one is logged. Cleared then, so the
 * offer goes back to whichever side is behind and Add set keeps alternating
 * on its own. Never stored: it is a half-finished tap, not a preference. */
const sideChoice = {};

/* With a coach's prescription on the exercise, the offer starts on the side
 * the next unfilled prescribed set names; past the prescription, or with none,
 * on whichever side is behind. Either way the lifter can change it. */
const chosenSide = (ex) => sideChoice[ex.id]
  || LiftSides.nextPrescribedSide(ex.prescribed, ex.eachSide, ex.sets || [])
  || LiftSides.nextSide(ex.sets || []);

/* A named set on a lift not logged per side -- one right-arm set in a bench
 * session -- still needs somewhere to be logged on that side. Until it is,
 * the L / R choice shows for this exercise, with Both beside it, without
 * changing the lifter's per-side preference for the lift. */
const pendingNamedSide = (ex) => !perSideOn(ex) && !!ex.prescribed
  && LiftSides.nextPrescribedSide(ex.prescribed, ex.eachSide, ex.sets || []) !== null;

/* ---------------- tiny DOM helpers ---------------- */

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/* A chip is a button whose selected state is drawn in colour. Colour is not
 * a state to a screen reader, so it says so with `aria-pressed` -- the fix
 * Coach's chipRow already has. A row of actions rather than choices (recent
 * foods) passes { toggle: false } and is plain buttons.
 *
 * The row is named by the label or heading drawn just above it, as a group,
 * so "Female, toggle button, pressed" is heard as part of "Sex". Picking a
 * chip usually re-renders the row, which drops keyboard focus onto the page;
 * it goes back to the chip that is now on. */
let chipGroupSeq = 0;

function chips(container, items, isOn, onPick, { toggle = true } = {}) {
  container.innerHTML = '';
  const title = container.previousElementSibling;
  if (title && /^(LABEL|H2|H3)$/.test(title.tagName) && !title.htmlFor) {
    if (!title.id) title.id = `chips-title-${++chipGroupSeq}`;
    container.setAttribute('role', 'group');
    container.setAttribute('aria-labelledby', title.id);
  }
  items.forEach((item) => {
    const on = isOn(item);
    const b = el('button', 'chip' + (on ? ' on' : ''), item.label);
    b.type = 'button';
    if (toggle) b.setAttribute('aria-pressed', String(on));
    b.onclick = () => {
      onPick(item);
      if (!toggle || (document.activeElement && document.activeElement !== document.body)) return;
      const box = container.isConnected ? container
        : (container.id && document.getElementById(container.id));
      const now = box && box.querySelector('[aria-pressed="true"]');
      if (now) now.focus({ preventScroll: true });
    };
    container.appendChild(b);
  });
}

function statline(parent, label, value) {
  const row = el('div', 'statline');
  row.appendChild(el('span', null, label));
  row.appendChild(el('span', null, value));
  parent.appendChild(row);
}

function bar(parent, name, eaten, target, unit = 'g') {
  const wrap = el('div');
  wrap.style.margin = '10px 0';
  const top = el('div', 'statline');
  top.appendChild(el('span', null, name));
  const over = target > 0 && eaten > target;
  const val = el('span', null, `${eaten} / ${target} ${unit}`);
  if (over) val.style.color = 'var(--accent-text)';
  top.appendChild(val);
  wrap.appendChild(top);
  const track = el('div', 'bar-track');
  const fill = el('div', 'bar-fill' + (over ? ' over' : ''));
  fill.style.width = `${target > 0 ? Math.min(100, (eaten / target) * 100) : 0}%`;
  track.appendChild(fill);
  wrap.appendChild(track);
  parent.appendChild(wrap);
}

/* ---------------- charts ---------------- */

const CHART = {
  calories: 'var(--accent)', protein: 'var(--accent-2)', carbs: '#5b8db8',
  fat: '#d9a441', fiber: '#8e7cc3', weight: 'var(--accent)', e1rm: '#5b8db8',
  volume: '#d9a441', time: '#8e7cc3', distance: 'var(--accent-2)',
};

function drawChart(canvas, series, labels) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  // Remembered so a change in the card's width can draw it again as it was.
  // See "canvases follow their width" below.
  canvas.drawnWidth = w;
  canvas.redraw = () => drawChart(canvas, series, labels);
  // Scaling for the display below overwrites the height attribute, so the
  // height the markup asked for is remembered the first time through. Reading
  // the attribute every time would multiply it by the pixel ratio on every
  // redraw, and the chart would march off the bottom of its own canvas.
  if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute('height') || '150';
  const h = parseInt(canvas.dataset.h, 10);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const all = series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);
  const max = all.length ? Math.max(...all) : 0;
  if (!max || labels.length < 2) {
    ctx.fillStyle = LiftAppearance.cssColor('var(--muted)');
    ctx.font = '14px -apple-system, sans-serif';
    ctx.fillText(t('Not enough logged yet to chart.'), 0, 20);
    return;
  }

  const pad = 16;
  const plotH = h - pad;
  const stepX = w / (labels.length - 1);

  ctx.strokeStyle = LiftAppearance.cssColor('var(--rule)');
  ctx.lineWidth = 1;
  [0, 0.5, 1].forEach((f) => {
    const y = plotH - plotH * f + pad / 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  });

  series.forEach((s) => {
    ctx.strokeStyle = LiftAppearance.cssColor(s.color);
    ctx.fillStyle = LiftAppearance.cssColor(s.color);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    let prev = null;
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { prev = null; return; }  // gap, not zero
      const x = stepX * i;
      const y = plotH - (v / max) * plotH + pad / 2;
      if (prev) {
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      prev = [x, y];
    });
  });

  ctx.fillStyle = LiftAppearance.cssColor('var(--muted)');
  ctx.font = '12px -apple-system, sans-serif';
  ctx.fillText(String(Math.round(max)), 0, 11);
}

function legend(node, series) {
  node.innerHTML = '';
  series.forEach((s) => {
    const span = el('span');
    const swatch = el('i');
    swatch.style.background = s.color;
    span.appendChild(swatch);
    span.appendChild(document.createTextNode(s.label));
    node.appendChild(span);
  });
}

/* ---------------- tabs ---------------- */

let currentTab = 'home';

function showTab(name) {
  currentTab = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  $('#' + name).classList.add('active');
  // Road Food is reached from Food and belongs to it, so Food stays lit.
  const lit = name === 'road' ? 'food' : name;
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === lit));
  $('#tabs').style.display = (name === 'calc') ? 'none' : 'flex';
  window.scrollTo(0, 0);
  render();
}

document.querySelectorAll('#tabs button').forEach((b) => {
  b.onclick = () => showTab(b.dataset.tab);
});

/* ---------------- home ---------------- */

/* Training settings on Home, beside Appearance: the rest a live session's tick
 * starts and whether it keeps the screen on (live-session.js), whether LIFT
 * suggests the next weight (progression.js), Plates and bars (plates.js), and
 * My equipment (my-equipment.js). Each is its own localStorage key and none is
 * in the backup -- preferences about this device's screen, like lift.perSide.
 * LIFT iOS keeps them all in Settings -> Training, under the same words. */
/* Which parts of Gyms are open, by gym id and part: where you are on the
 * screen, not stored. */
const openGymParts = new Set();
const gymPart = (id, part, summary) => {
  const d = el('details', 'equipment');
  const k = `${id}:${part}`;
  d.open = openGymParts.has(k);
  d.ontoggle = () => { if (d.open) openGymParts.add(k); else openGymParts.delete(k); };
  d.appendChild(el('summary', null, summary));
  return d;
};
const gymById = (id) => LiftGyms.load(localStorage, uid).gyms.find((g) => g.id === id);

function switchRow(text, on, onChange) {
  const row = el('label', 'switchrow');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  box.onchange = () => onChange(box.checked);
  row.appendChild(box);
  row.appendChild(el('span', null, text));
  return row;
}

/* "Rest between sets": a stepper, as iOS's is -- 30 seconds to 5 minutes in
 * steps of 15. The value is what a tick in a live session starts. */
function restStepperRow() {
  const row = el('div', 'stepperrow');
  const seconds = LiftLiveSession.restSeconds(localStorage);
  const label = el('span', 'stepperlabel', t('Rest between sets'));
  label.id = 'rest-seconds-label';
  row.appendChild(label);
  const value = el('span', 'steppervalue', LiftLiveSession.clock(seconds || 0));
  value.setAttribute('aria-live', 'polite');
  row.appendChild(value);
  const step = (by, text, name, disabled) => {
    const b = el('button', 'ghost stepbtn', text);
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.disabled = disabled;
    b.onclick = () => {
      LiftLiveSession.setRestSeconds((seconds || LiftLiveSession.DEFAULT_REST_SECONDS) + by, localStorage);
      renderTrainingSettings();
      const again = $('#training-settings').querySelector(`[aria-label="${name}"]`);
      if (again && !again.disabled) again.focus({ preventScroll: true });
    };
    return b;
  };
  const s = seconds || 0;
  row.appendChild(step(-LiftLiveSession.REST_STEP, '\u2212', t('Rest between sets, fifteen seconds less'),
    s <= LiftLiveSession.REST_MIN));
  row.appendChild(step(LiftLiveSession.REST_STEP, '+', t('Rest between sets, fifteen seconds more'),
    s >= LiftLiveSession.REST_MAX));
  return row;
}

/* Plates and bars: what each bar weighs and which plates are on the rack, in
 * pounds, the one unit this build weighs in (plates.js), for one gym
 * (gyms.js). iOS's Settings -> Training -> Plates and bars, same words. */
function platesPanel(gymId) {
  const setup = gymById(gymId).plates;
  const list = gymPart(gymId, 'plates', t('Plates and bars'));
  const store = (change) => {
    const fresh = gymById(gymId).plates;
    change(fresh);
    LiftGyms.setPlates(localStorage, gymId, fresh);
    return fresh;
  };

  list.appendChild(el('h3', 'platehead', t('Bars')));
  LiftPlates.BARS.forEach((bar) => {
    const row = el('label', 'platerow');
    row.appendChild(el('span', null, bar.displayName));
    const box = el('span', 'plateinput');
    const input = el('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.step = 'any';
    input.value = LiftPlates.text(LiftPlates.barWeight(setup, bar.id));
    input.setAttribute('aria-label', t('{bar} weight, lb', { bar: bar.displayName }));
    input.onchange = () => {
      const fresh = store((rack) => LiftPlates.setBar(rack, bar.id, parseFloat(input.value) || 0));
      input.value = LiftPlates.text(LiftPlates.barWeight(fresh, bar.id));
      if (currentTab === 'train') render();
    };
    box.appendChild(input);
    box.appendChild(el('span', 'muted', 'lb'));
    row.appendChild(box);
    list.appendChild(row);
  });
  list.appendChild(el('p', 'muted', t('What the bar weighs on its own. Smith machine bars vary; check yours.')));

  list.appendChild(el('h3', 'platehead', t('Plates')));
  setup.plates.forEach((plate) => {
    const row = el('div', 'stepperrow');
    const name = `${LiftPlates.text(plate.weight)} lb`;
    row.appendChild(el('span', 'stepperlabel', name));
    row.appendChild(el('span', 'steppervalue',
      plate.pairs === 0 ? t('None') : tn('{count} pair', '{count} pairs', plate.pairs)));
    [[-1, '−', t('one pair fewer')], [1, '+', t('one pair more')]].forEach(([by, text, words]) => {
      const b = el('button', 'ghost stepbtn', text);
      b.type = 'button';
      const label = `${name}, ${words}`;
      b.setAttribute('aria-label', label);
      b.disabled = by < 0 ? plate.pairs <= 0 : plate.pairs >= LiftPlates.MOST_PAIRS;
      b.onclick = () => {
        store((rack) => LiftPlates.setPairs(rack, LiftPlates.pairsOf(rack, plate.weight) + by, plate.weight));
        renderTrainingSettings();
        const again = $('#training-settings').querySelector(`[aria-label="${label}"]`);
        if (again && !again.disabled) again.focus({ preventScroll: true });
      };
      row.appendChild(b);
    });
    list.appendChild(row);
  });
  list.appendChild(el('p', 'muted', t("Pairs, because a plate goes on each end. When your plates can't make "
    + "a set's weight exactly, LIFT shows the closest load under it.")));
  const reset = el('button', 'ghost wide', t('Reset to a standard gym'));
  reset.onclick = () => {
    LiftGyms.setPlates(localStorage, gymId, LiftPlates.standard('lb'));
    renderTrainingSettings();
  };
  list.appendChild(reset);
  return list;
}

/* A gym's equipment: My equipment's switches, for this gym. */
function equipmentPanel(gymId) {
  const notOwned = new Set(gymById(gymId).notOwned);
  const list = gymPart(gymId, 'equipment', t('Equipment'));
  LiftEquipment.KINDS.forEach((kind) => {
    list.appendChild(switchRow(kind.displayName, !notOwned.has(kind.id), (owned) => {
      if (owned) notOwned.delete(kind.id); else notOwned.add(kind.id);
      LiftGyms.setNotOwned(localStorage, gymId, notOwned);
      renderTrainingSettings();
    }));
  });
  list.appendChild(el('p', 'muted',
    t("Exercise search shows what you can do with what's switched on, and says how many it left out. "
    + 'An exercise with no equipment listed always shows.')));
  if (notOwned.size) {
    const all = el('button', 'ghost wide', t('I have all of it'));
    all.onclick = () => { LiftGyms.setNotOwned(localStorage, gymId, new Set()); renderTrainingSettings(); };
    list.appendChild(all);
  }
  return list;
}

/* A gym's dumbbells: the weights owned, in pounds. A dumbbell lift's next
 * weight goes up to the next one here, and warm-ups round down to them. */
function dumbbellsPanel(gymId) {
  const list = gymPart(gymId, 'dumbbells', t('Dumbbells'));
  const label = el('label', null, t('Dumbbells you have (lb)'));
  const input = el('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.id = `dumbbells-${gymId}`;
  label.htmlFor = input.id;
  input.value = gymById(gymId).dumbbells.map((d) => LiftPlates.text(d)).join(', ');
  input.onchange = () => {
    const weights = input.value.split(/[,\s]+/).map((v) => parseFloat(v)).filter((v) => isFinite(v) && v > 0);
    LiftGyms.setDumbbells(localStorage, gymId, weights);
    input.value = gymById(gymId).dumbbells.map((d) => LiftPlates.text(d)).join(', ');
    if (currentTab === 'train') render();
  };
  list.appendChild(label);
  list.appendChild(input);
  list.appendChild(el('p', 'muted', t('Separated by commas, one weight per pair. A dumbbell lift goes up to '
    + 'the next one you have.')));
  const reset = el('button', 'ghost wide', t('Reset to 5 to 100 lb'));
  reset.onclick = () => { LiftGyms.setDumbbells(localStorage, gymId, LiftGyms.defaultDumbbells()); renderTrainingSettings(); };
  list.appendChild(reset);
  return list;
}

/* Gyms (gyms.js): each with its equipment, plates and bars, and dumbbells.
 * The first one is built from the settings this browser already had. */
function gymsPanel() {
  const state = LiftGyms.load(localStorage, uid);
  const list = gymPart('all', 'gyms', t('Gyms'));
  state.gyms.forEach((g) => {
    const gym = gymPart(g.id, 'gym', g.name + (state.gyms.length > 1 && g.id === state.current ? t(' (current)') : ''));
    gym.classList.add('gym');
    const nameLabel = el('label', null, t('Name'));
    const name = el('input');
    name.type = 'text';
    name.id = `gym-name-${g.id}`;
    nameLabel.htmlFor = name.id;
    name.value = g.name;
    name.onchange = () => { LiftGyms.rename(localStorage, g.id, name.value); renderTrainingSettings(); if (currentTab === 'train') render(); };
    gym.appendChild(nameLabel);
    gym.appendChild(name);
    gym.appendChild(equipmentPanel(g.id));
    gym.appendChild(platesPanel(g.id));
    gym.appendChild(dumbbellsPanel(g.id));
    if (state.gyms.length > 1) {
      const del = el('button', 'ghost wide', t('Delete gym'));
      del.onclick = () => {
        if (!confirm(LiftGyms.deleteQuestion(g.name))) return;
        LiftGyms.remove(localStorage, g.id);
        renderTrainingSettings();
        if (currentTab === 'train') render();
      };
      gym.appendChild(del);
    }
    list.appendChild(gym);
  });
  const add = el('button', 'ghost wide', t('Add a gym'));
  add.onclick = () => {
    const name = prompt(t('Name this gym'), '');
    if (name === null) return;
    const gym = LiftGyms.add(localStorage, name, uid);
    openGymParts.add(`${gym.id}:gym`);
    renderTrainingSettings();
  };
  list.appendChild(add);
  list.appendChild(el('p', 'muted', t('Train shows which gym you are in once you have two. Plates, equipment '
    + "and dumbbells follow it. Your training log doesn't record a gym.")));
  return list;
}

function renderTrainingSettings() {
  const card = $('#training-settings');
  card.innerHTML = '';
  card.appendChild(restStepperRow());
  card.appendChild(switchRow(t('Keep the screen on'), LiftLiveSession.screenEnabled(localStorage),
    (on) => { LiftLiveSession.setScreenEnabled(on, localStorage); syncScreenHold(); }));
  card.appendChild(switchRow(t('Suggest the next weight'), LiftProgression.enabled(localStorage),
    (on) => LiftProgression.setEnabled(on, localStorage)));
  card.appendChild(switchRow(t('Suggest a lighter week'), LiftDeload.enabled(localStorage),
    (on) => LiftDeload.setEnabled(on, localStorage)));
  card.appendChild(switchRow(t('Suggest warmups'), LiftWarmup.enabled(localStorage),
    (on) => LiftWarmup.setEnabled(on, localStorage)));
  card.appendChild(el('p', 'muted',
    t('In a live session, tick a set done to start your rest. While a live session is running, the '
    + "screen doesn't lock. A gym's plates and bars work out what to load for a set on a bar, and its "
    + 'equipment narrows exercise search to what you have. For an exercise from one of your own '
    + 'routines, LIFT suggests the next weight from your last session: up a step when every set '
    + "reached its reps, the same again when one didn't, and a little lighter after two short "
    + 'sessions in a row. LIFT works out warmups from your working weight and the plates you have, '
    + 'and adds them when you tap Add.')));
  card.appendChild(switchRow(t('Show effort as RIR'), effortScale() === 'rir',
    (on) => { LiftEffort.setScale(on ? 'rir' : 'rpe', localStorage); }));
  card.appendChild(el('p', 'muted',
    t('RIR is reps in reserve: how many more you could have done. LIFT shows it as 10 − RPE and '
    + 'still saves RPE, so your log and your coach read the same.')));
  card.appendChild(gymsPanel());
}

/* ---------------- maps ----------------
 *
 * Home -> Maps: the street areas downloaded for route maps (map/map.js), and
 * the ways to download one. iOS's Settings -> Maps (MapsSection and
 * StreetsSheet) under the same words, which are LiftMap.copy's. Nothing is
 * asked of any server until Download is pressed in the sheet below, and
 * nothing updates on its own. Where the person is is read only when they press
 * "Download streets around here".
 *
 * The sheet is inline, not a dialog. Its state lives here rather than in the
 * DOM because render() rebuilds Home: a download keeps running, and the next
 * render shows its progress. Update downloads the same area again as a new
 * area and deletes the old one only once the new one has finished, so a
 * failed update leaves the streets the person had. Cancel removes an area the
 * sheet began; one from the list that did not finish stays, to try again. */
// map.js is the kit's bytes (map-files.sha256), so its English is the key and
// the words are translated here; the attribution is credits and stays as is.
// i18n.test.mjs checks every one has an entry.
const mapCopy = Object.freeze(Object.fromEntries(Object.entries(LiftMap.copy)
  .map(([k, v]) => [k, k === 'attribution' ? v : t(v)])));
let mapSheet = null;
let mapLocating = false;
let mapNote = '';
let mapProgress = null;

function mapAreaRow(area, unfinished) {
  const row = el('div', 'maparea');
  const text = el('div');
  text.appendChild(el('div', null, area.name));
  text.appendChild(el('div', 'muted small', unfinished ? mapCopy.notFinished : LiftMap.detailLine(area)));
  row.appendChild(text);
  const act = (label, fn) => {
    const b = el('button', 'ghost', label);
    b.type = 'button';
    b.setAttribute('aria-label', `${label} ${area.name}`);
    b.onclick = fn;
    row.appendChild(b);
  };
  if (unfinished) {
    act(mapCopy.tryAgain, () => openMapSheet({ mode: 'resume', name: area.name, plan: LiftMap.replan(area), areaId: area.id }));
  } else {
    act(mapCopy.update, () => openMapSheet({ mode: 'update', name: area.name, plan: LiftMap.replan(area), replacing: area.id }));
  }
  act(mapCopy.delete, () => {
    if (!confirm(`${t('Delete {name}?', { name: area.name })}\n${mapCopy.deleteMessage}`)) return;
    LiftMap.deleteArea(area.id).then(renderMaps, renderMaps);
  });
  return row;
}

function openMapSheet({ mode, name, plan, areaId = null, replacing = null }) {
  mapSheet = { mode, name, plan, areaId, replacing, phase: mode === 'resume' ? 'failed' : 'ready', done: 0, total: 0, abort: null };
  renderMaps();
  const focus = $('#maps-section').querySelector('.mapsheet button:not(.ghost), .mapsheet button');
  if (focus) focus.focus({ preventScroll: true });
}

function offerAround(lat, lon) {
  openMapSheet({ mode: 'new', name: LiftMap.nameAround(lat, lon), plan: LiftMap.plan(lat, lon, LiftMap.startingKm) });
}

function aroundHere() {
  if (mapLocating || !navigator.geolocation) return;
  mapLocating = true;
  mapNote = '';
  renderMaps();
  navigator.geolocation.getCurrentPosition(
    (position) => {
      mapLocating = false;
      offerAround(position.coords.latitude, position.coords.longitude);
    },
    (error) => {
      mapLocating = false;
      mapNote = error.code === 1
        ? t('Location is turned off for this site. Allow it in your browser settings to download streets around here.')
        : t("Couldn't find where you are.");
      renderMaps();
    },
    { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 });
}

function mapProgressPaint() {
  const s = mapSheet;
  if (!s || !mapProgress || !mapProgress.isConnected) return;
  mapProgress.max = Math.max(s.total, 1);
  mapProgress.value = s.done;
}

function startMapDownload() {
  const s = mapSheet;
  if (!s || s.phase === 'downloading' || s.phase === 'cancelling') return;
  s.phase = 'downloading';
  s.done = 0;
  s.total = s.plan.tiles.length;
  s.abort = new AbortController();
  const progress = (done, total) => { s.done = done; s.total = total; mapProgressPaint(); };
  const run = s.areaId
    ? LiftMap.resume(s.areaId, s.plan, progress, { signal: s.abort.signal, deleteOnCancel: s.mode !== 'resume' })
    : LiftMap.download(s.plan, s.name, progress, { signal: s.abort.signal });
  renderMaps();
  run.then(() => {
    if (mapSheet !== s) return;
    mapSheet = null;
    const after = () => { renderMaps(); refreshRoutes(); };
    // The update's old area goes only now, with the new one safely in.
    (s.replacing ? LiftMap.deleteArea(s.replacing) : Promise.resolve()).then(after, after);
  }, (error) => {
    if (mapSheet !== s) return;
    if (error && error.code === 'cancelled') { mapSheet = null; renderMaps(); return; }
    if (error && error.areaId) s.areaId = error.areaId;
    s.phase = 'failed';
    renderMaps();
  });
}

function cancelMapSheet() {
  const s = mapSheet;
  if (!s || s.phase === 'cancelling') return;
  if (s.phase === 'downloading') {
    // The download stops, waits for what is in flight, and removes the area it
    // began; the sheet closes when that is done.
    s.phase = 'cancelling';
    s.abort.abort();
    renderMaps();
    return;
  }
  // Ready, or failed and waiting on Try again. An area this sheet began goes.
  const began = s.areaId && s.mode !== 'resume' ? s.areaId : null;
  mapSheet = null;
  (began ? LiftMap.deleteArea(began) : Promise.resolve()).then(renderMaps, renderMaps);
}

function mapSheetCard(card) {
  const s = mapSheet;
  const box = el('div', 'mapsheet');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', mapCopy.title);
  box.appendChild(el('strong', 'cardtitle', mapCopy.title));
  box.appendChild(el('p', null, s.name));
  const busy = s.phase === 'downloading' || s.phase === 'cancelling';
  if (s.mode === 'new' && s.plan.detailKm !== 0) {
    box.appendChild(el('label', null, mapCopy.streetsWithin));
    const radius = el('div', 'chips');
    radius.id = 'maps-radius';
    box.appendChild(radius);
    chips(radius, LiftMap.detailChoices.map((km) => ({ label: LiftMap.radiusText(km), km })),
      (i) => i.km === s.plan.detailKm,
      (i) => { if (!busy && !s.areaId) { s.plan = LiftMap.plan(s.plan.latitude, s.plan.longitude, i.km); renderMaps(); } });
    // Fixed once the area is begun: a retry fills the area it was.
    if (busy || s.areaId) radius.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  }
  box.appendChild(el('p', null, t('About {size}', { size: LiftMap.bytesText(s.plan.estimatedBytes) })));
  box.appendChild(el('p', 'muted small', mapCopy.source));
  box.appendChild(el('p', 'muted small', mapCopy.serverLearns));

  if (busy) {
    mapProgress = el('progress');
    mapProgress.setAttribute('aria-label', mapCopy.downloading);
    box.appendChild(el('p', 'muted', mapCopy.downloading));
    box.appendChild(mapProgress);
    mapProgressPaint();
  } else if (s.phase === 'failed') {
    box.appendChild(el('p', null, mapCopy.failure)).setAttribute('role', 'alert');
  }

  const row = el('div', 'row');
  const cancel = el('button', 'ghost', mapCopy.cancel);
  cancel.type = 'button';
  cancel.disabled = s.phase === 'cancelling';
  cancel.onclick = cancelMapSheet;
  row.appendChild(cancel);
  if (!busy) {
    const go = el('button', null, s.phase === 'failed' ? mapCopy.tryAgain : mapCopy.download);
    go.type = 'button';
    go.onclick = startMapDownload;
    row.appendChild(go);
  }
  box.appendChild(row);
  card.appendChild(box);
}

function renderMaps() {
  const card = $('#maps-section');
  if (!card) return;
  mapProgress = null;
  card.innerHTML = '';

  if (mapSheet) {
    mapSheetCard(card);
    return;
  }

  const finished = LiftMap.areas();
  const unfinished = LiftMap.unfinishedAreas();
  finished.forEach((area) => card.appendChild(mapAreaRow(area, false)));
  unfinished.forEach((area) => card.appendChild(mapAreaRow(area, true)));
  if (!finished.length && !unfinished.length) card.appendChild(el('p', 'muted', mapCopy.noStreets));

  if (navigator.geolocation) {
    const here = el('button', 'wide ghost', mapLocating ? t('Finding where you are…') : mapCopy.aroundHere);
    here.type = 'button';
    here.disabled = mapLocating;
    here.onclick = aroundHere;
    card.appendChild(here);
  }
  const last = LiftOutdoor.lastRoute(outdoor);
  if (last && last.route && last.route.length) {
    const start = last.route[0];
    const near = el('button', 'wide ghost', mapCopy.aroundLastRun);
    near.type = 'button';
    near.onclick = () => offerAround(start[0], start[1]);
    card.appendChild(near);
  }
  if (mapNote) card.appendChild(el('p', 'muted', mapNote)).setAttribute('role', 'status');
  card.appendChild(el('p', 'muted', mapCopy.mapsFooter));
}

// An area finished or went, here or in another tab.
window.addEventListener('liftmap:changed', () => { if (!mapSheet) renderMaps(); });

function renderHome() {
  renderCoach();
  renderBackupNote();
  renderTrainingSettings();
  renderHeartRateSettings();
  renderMaps();
  const today = todayKey();
  const eaten = totals(entriesFor(today));

  const summary = $('#goal-summary');
  summary.innerHTML = '';
  const card = el('div', 'card');
  if (!goal) {
    card.appendChild(el('p', null, t('No goal set yet.')));
    card.appendChild(el('p', 'muted', t('Work out your daily calories and macros to start tracking against them.')));
    const b = el('button', null, t('Set my goal'));
    b.onclick = () => showTab('calc');
    card.appendChild(b);
  } else {
    const remaining = remainingFor(today).calories;
    card.appendChild(el('div', 'big', remaining >= 0 ? t('{kcal} kcal left', { kcal: remaining }) : t('{kcal} kcal over', { kcal: -remaining })));
    card.appendChild(el('p', 'muted', t('{eaten} of {goal}', { eaten: eaten.calories, goal: goal.calories })));
    bar(card, t('Protein'), eaten.proteinG, goal.proteinG);
    bar(card, t('Fat'), eaten.fatG, goal.fatG);
    bar(card, t('Carbs'), eaten.carbsG, goal.carbsG);
    bar(card, t('Fiber'), eaten.fiberG, goal.fiberG);
  }
  summary.appendChild(card);

  const training = $('#today-training');
  training.innerHTML = '';
  const todays = sessionsFor(today);
  const todaysOutdoor = outdoorOn(today);
  if (!todays.length && !todaysOutdoor.length) {
    training.appendChild(el('p', 'muted', t('Nothing logged today.')));
  } else {
    todaysOutdoor.forEach((a) => {
      training.appendChild(el('div', null, outdoorLabel(a.activityType)));
      training.appendChild(el('p', 'muted', outdoorSummary(a)));
    });
    todays.forEach((s) => {
      training.appendChild(el('div', null, s.name || t('Workout')));
      training.appendChild(el('p', 'muted',
        t('{exercises} exercises - {sets} sets - {volume} lb', { exercises: (s.exercises || []).length, sets: sessionSets(s), volume: Math.round(sessionVolume(s)) })));
    });
  }

  const fuel = $('#today-fuel');
  fuel.innerHTML = '';
  statline(fuel, t('Calories'), `${eaten.calories} kcal`);
  statline(fuel, t('Protein'), `${eaten.proteinG} g`);
  statline(fuel, t('Carbs'), `${eaten.carbsG} g`);
  statline(fuel, t('Fat'), `${eaten.fatG} g`);
  statline(fuel, t('Fiber'), `${eaten.fiberG} g`);
  nutrientRows(fuel, entriesFor(today));

  const week = lastNDays(7);
  const weekSessions = workouts.filter((w) => week.includes(w.date));

  const wt = $('#week-training');
  wt.innerHTML = '';
  statline(wt, t('Workouts'), String(weekSessions.length));
  statline(wt, t('Total volume'), `${Math.round(weekSessions.reduce((t, s) => t + sessionVolume(s), 0))} lb`);
  statline(wt, t('Total sets'), String(weekSessions.reduce((t, s) => t + sessionSets(s), 0)));

  renderSteps();
  renderBodyWeight();
  renderProgress();
  renderWeekFuel(week);
}

/* Manual entry only — there's no browser API for HealthKit or Health Connect,
 * so this can't auto-read steps the way the native Android and iOS apps do.
 * See the note rendered into the card below. */
function renderSteps() {
  const today = todayKey();
  const goalSteps = settings.stepGoal || 10000;
  const card = $('#today-steps');
  card.innerHTML = '';

  bar(card, t('Today'), steps[today] || 0, goalSteps, 'steps');

  const input = el('input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.placeholder = t('Steps today');
  input.style.marginTop = '12px';
  input.value = steps[today] || '';
  input.onchange = () => {
    const v = parseInt(input.value, 10);
    steps[today] = isNaN(v) || v < 0 ? 0 : v;
    save(KEY.steps, steps);
    renderSteps();
  };
  card.appendChild(input);

  const row = el('div', 'row');
  const editGoal = el('button', 'ghost', t('Edit goal'));
  editGoal.onclick = () => {
    const v = prompt(t('Daily step goal'), String(goalSteps));
    if (v === null) return;
    const n = parseInt(v, 10);
    if (!isNaN(n) && n > 0) {
      settings.stepGoal = n;
      save(KEY.settings, settings);
      renderSteps();
    }
  };
  row.appendChild(editGoal);
  card.appendChild(row);

  card.appendChild(el('p', 'muted',
    t('Entered by hand — browsers can’t read Health Connect or HealthKit. ' +
    'The Android and iOS apps track this automatically.')));
}

let selectedExercise = null;

function knownExercises() {
  const seen = new Map();
  [...workouts].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .forEach((s) => (s.exercises || []).forEach((ex) => {
      const k = matchKey(ex.name, ex.equipment);
      if (!seen.has(k)) seen.set(k, ex);
    }));
  return [...seen.values()].slice(0, 20);
}

function renderProgress() {
  const options = knownExercises();
  const chipBox = $('#progress-chips');
  const card = $('#progress-card');
  card.innerHTML = '';

  if (!options.length) {
    chipBox.innerHTML = '';
    card.appendChild(el('p', 'muted', t('Log a workout and your lifts will chart here.')));
    return;
  }

  if (!selectedExercise || !options.some((o) => matchKey(o.name, o.equipment) === selectedExercise)) {
    selectedExercise = matchKey(options[0].name, options[0].equipment);
  }

  chips(
    chipBox,
    options.map((o) => ({ label: o.equipment ? `${o.name} (${o.equipment})` : o.name, ex: o })),
    (item) => matchKey(item.ex.name, item.ex.equipment) === selectedExercise,
    (item) => { selectedExercise = matchKey(item.ex.name, item.ex.equipment); renderProgress(); }
  );

  // Plotted per session it appeared in, not per calendar day — an exercise
  // trained twice a week would otherwise be mostly empty space.
  const history = [...workouts]
    .sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
    .flatMap((s) => (s.exercises || []).map((ex) => ({ date: s.date, ex })))
    .filter((h) => matchKey(h.ex.name, h.ex.equipment) === selectedExercise)
    .filter((h) => (h.ex.sets || []).length)
    .slice(-10);

  /* Every measure takes a list of sets rather than the exercise, so the same
   * one can be asked about one side. */
  const topWeightIn = (sets) => {
    const ws = sets.map((s) => s.weightLb).filter((v) => v != null);
    return ws.length ? Math.max(...ws) : null;
  };
  const topWeight = (ex) => topWeightIn(ex.sets || []);
  // Epley: reliable to about five reps, optimistic beyond ten. In sides.js,
  // where the imbalance maths reads it too.
  const e1rm = (ex) => LiftSides.e1rm(ex.sets || []);

  const chosen = options.find((o) => matchKey(o.name, o.equipment) === selectedExercise);
  card.appendChild(el('h3', null, chosen.equipment ? `${chosen.name} (${chosen.equipment})` : chosen.name));

  const sumIn = (sets, key) => sets.reduce((t, st) => t + (st[key] || 0), 0);
  const sumOf = (ex, key) => sumIn(ex.sets || [], key);
  // A session that logged none of this metric is a gap in the line, not a zero:
  // drawChart skips null and would otherwise draw a dive to the axis.
  const scaled = (ex, key, divisor) => {
    const total = sumOf(ex, key);
    return total ? total / divisor : null;
  };
  const volumeIn = (sets) => sets
    .reduce((t, st) => t + ((st.weightLb || 0) * (st.reps || 0)), 0);
  const exVolume = (ex) => volumeIn(ex.sets || []);

  /* Left and right are different lifts wherever sets are grouped -- the same
   * rule equipment already follows, and the reason a cable pulldown and a
   * machine pulldown are not one line. Merged, the two sides average into a
   * zig-zag that is neither of them, and the one question this chart is open
   * to answer -- is my left catching up -- cannot be asked of it.
   *
   * Sets logged before the toggle went on carry no side and are in neither
   * line. They are still in the stats above, which are the exercise. */
  const sided = history.some((h) => LiftSides.anySided(h.ex.sets || []));
  const setsOn = (ex, side) => LiftSides.onSide(ex.sets || [], side);
  // Left is the accent colour in every mode, so the two lines never swap
  // meaning when the focus does.
  const bySide = (label, measure) => [
    { label: `${label} L`, color: CHART.weight,
      values: history.map((h) => measure(setsOn(h.ex, LiftSides.LEFT)) || null) },
    { label: `${label} R`, color: CHART.e1rm,
      values: history.map((h) => measure(setsOn(h.ex, LiftSides.RIGHT)) || null) },
  ];

  const weights = history.map((h) => topWeight(h.ex)).filter((v) => v != null);
  const rms = history.map((h) => e1rm(h.ex)).filter((v) => v != null);
  const best = (values) => (values.length ? Math.max(...values) : null);

  statline(card, t('Sessions'), String(history.length));

  /* Which two numbers matter depends on what you train for, and the old chart
   * answered "top weight and estimated 1RM" for everyone -- so an endurance or
   * Hyrox user got two dashes and a flat line.
   *
   * drawChart scales every series against ONE shared maximum, so a mode may
   * only pair series of comparable magnitude: pounds against pounds, or km
   * against minutes. Pairing metres with minutes would pin the minutes to the
   * baseline and look like a bug. Where nothing comparable exists, one series
   * is the honest answer. */
  const f = currentFocus();
  let series;

  if (f.chart === 'volume') {
    const volumes = history.map((h) => exVolume(h.ex)).filter((v) => v > 0);
    statline(card, t('Best volume'), volumes.length ? `${Math.round(best(volumes))} lb` : '-');
    statline(card, t('Most recent'), volumes.length ? `${Math.round(volumes[volumes.length - 1])} lb` : '-');
    statline(card, t('Best weight'), weights.length ? `${Math.round(best(weights))} lb` : '-');
    series = sided ? bySide(t('Volume'), volumeIn) : [
      { label: t('Volume'), color: CHART.volume, values: history.map((h) => exVolume(h.ex) || null) },
    ];
  } else if (f.chart === 'work') {
    const times = history.map((h) => sumOf(h.ex, 'durationSec')).filter((v) => v > 0);
    statline(card, t('Longest'), times.length ? clock(best(times)) : '-');
    statline(card, t('Most recent'), times.length ? clock(times[times.length - 1]) : '-');
    statline(card, t('Total reps'), String(history.reduce((t, h) => t + sumOf(h.ex, 'reps'), 0) || '-'));
    series = sided ? bySide(t('Time (min)'), (sets) => sumIn(sets, 'durationSec') / 60) : [
      { label: t('Working time (min)'), color: CHART.time,
        values: history.map((h) => scaled(h.ex, 'durationSec', 60)) },
    ];
  } else if (f.chart === 'pace') {
    const metres = history.map((h) => sumOf(h.ex, 'distanceMeters')).filter((v) => v > 0);
    const times = history.map((h) => sumOf(h.ex, 'durationSec')).filter((v) => v > 0);
    statline(card, t('Furthest'), metres.length ? distanceLabel(best(metres)) : '-');
    statline(card, t('Most recent'), metres.length ? distanceLabel(metres[metres.length - 1]) : '-');
    statline(card, t('Longest'), times.length ? clock(best(times)) : '-');
    // Distance alone. km and minutes are both small numbers and would share an
    // axis legibly here, but Android's LineChart prints its shared maximum as
    // the axis label, where one number over two units is simply wrong -- and
    // the two apps charting endurance differently is worse than one fewer line.
    series = sided ? bySide(t('Distance (km)'), (sets) => sumIn(sets, 'distanceMeters') / 1000) : [
      { label: t('Distance (km)'), color: CHART.distance,
        values: history.map((h) => scaled(h.ex, 'distanceMeters', 1000)) },
    ];
  } else {
    statline(card, t('Best weight'), weights.length ? `${Math.round(best(weights))} lb` : '-');
    statline(card, t('Most recent'), weights.length ? `${Math.round(weights[weights.length - 1])} lb` : '-');
    statline(card, t('Best est. 1RM'), rms.length ? `${Math.round(best(rms))} lb` : '-');
    series = sided ? bySide(t('Est. 1RM'), LiftSides.e1rm) : [
      { label: t('Top weight'), color: CHART.weight, values: history.map((h) => topWeight(h.ex)) },
      { label: t('Est. 1RM'), color: CHART.e1rm, values: history.map((h) => e1rm(h.ex)) },
    ];
  }

  if (sided) renderImbalance(card, history);

  const canvas = el('canvas');
  canvas.setAttribute('height', '150');
  card.appendChild(canvas);
  const lg = el('div', 'legend');
  card.appendChild(lg);
  requestAnimationFrame(() => drawChart(canvas, series, history.map((h) => shortLabel(h.date))));
  legend(lg, series);
}

/* The imbalance between two sides, over the sessions the chart is showing --
 * the same window, so the number and the lines tell one story.
 *
 * Tracked and shown, never targeted, the same discipline saturated fat, sugar
 * and sodium are held to: no goal, no threshold, no colour, no advice. A gap
 * of ten percent is ordinary in most people, this app is not qualified to say
 * what yours means, and a trainer is. The maths is in sides.js. */
function renderImbalance(card, history) {
  const rms = (side) => history.map((h) => LiftSides.e1rm(LiftSides.onSide(h.ex.sets || [], side)));
  const gap = LiftSides.imbalance(rms(LiftSides.LEFT), rms(LiftSides.RIGHT));

  // Timed or bodyweight work has no estimated 1RM on either side, and an
  // "Imbalance —" line under it would be a promise this lift cannot keep.
  if (!gap.enough && !gap.sessions.left && !gap.sessions.right) return;

  // The words are sides.js's, shared with Coach web, Coach iOS and Coach
  // Android, so a lifter and their trainer read the same sentence.
  const lines = LiftSides.imbalanceLines(gap);
  statline(card, t('Imbalance'), lines.headline);
  card.appendChild(el('p', 'muted', lines.detail));
}

function renderWeekFuel(week) {
  const logged = week.filter((d) => entriesFor(d).length);
  const weekCals = logged.reduce((t, d) => t + totals(entriesFor(d)).calories, 0);

  const stats = $('#week-fuel-stats');
  stats.innerHTML = '';
  statline(stats, t('Days logged'), t('{n} of 7', { n: logged.length }));
  // Averaged over days actually logged — skipping a day shouldn't look like
  // eating less.
  statline(stats, t('Average calories'), logged.length ? `${Math.round(weekCals / logged.length)} kcal` : '-');

  const val = (d, field) => entriesFor(d).length ? totals(entriesFor(d))[field] : null;

  const calSeries = [{ label: t('Calories'), color: CHART.calories, values: week.map((d) => val(d, 'calories')) }];
  const macroSeries = [
    { label: t('Protein'), color: CHART.protein, values: week.map((d) => val(d, 'proteinG')) },
    { label: t('Carbs'), color: CHART.carbs, values: week.map((d) => val(d, 'carbsG')) },
    { label: t('Fat'), color: CHART.fat, values: week.map((d) => val(d, 'fatG')) },
    { label: t('Fiber'), color: CHART.fiber, values: week.map((d) => val(d, 'fiberG')) },
  ];
  const labels = week.map(shortLabel);

  requestAnimationFrame(() => {
    drawChart($('#chart-calories'), calSeries, labels);
    drawChart($('#chart-macros'), macroSeries, labels);
  });
  legend($('#legend-calories'), calSeries);
  legend($('#legend-macros'), macroSeries);
}

$('#open-calc').onclick = () => showTab('calc');

/* ---------------- progress: body weight, photos, muscles, your year ----------------
 *
 * LIFT iOS's Home -> Body weight and Train -> Muscles this week and Your year
 * (lift-ios #60), in the same words. The rules are progress.js, which node
 * tests; this is the drawing. Counting, never grading. */

/* The reader's first day of the week, as the iPhone takes it from the reader's
 * calendar. Where the browser cannot say (Firefox has no week info), Monday. */
const firstWeekday = (() => {
  try {
    const loc = new Intl.Locale(navigator.language || 'en-US');
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay % 7;
  } catch (e) { /* fall through */ }
  return 1;
})();

/* The goal is a preference about this screen, not a weigh-in: its own key,
 * not in the backup, as iOS keeps it in UserDefaults. Pounds, like `weights`. */
const bodyWeightGoal = () => {
  const v = Number(load(KEY.bodyWeightGoal, 0));
  return isFinite(v) && v > 0 ? v : 0;
};

function renderBodyWeight() {
  const pts = LiftProgress.bodyWeight.points(weights, shiftDate(todayKey(), -90));
  const goalLb = bodyWeightGoal();
  const line = LiftProgress.bodyWeight.summary(pts, goalLb);
  const summary = $('#bw-summary');
  summary.textContent = line || t('No weigh-ins in the last 90 days.');
  summary.className = line ? '' : 'muted';
  const canvas = $('#bw-chart');
  canvas.classList.toggle('hidden', pts.length < 2);
  if (pts.length > 1) requestAnimationFrame(() => drawWeightChart(canvas, pts, goalLb));
}

/* The last 90 days as a line on a time axis, the scale fitted to the weights
 * rather than starting at zero, and the goal as a dashed line when one is set.
 * drawChart cannot do this: it spaces points evenly and starts at zero, where
 * a 5 lb change in 190 is a flat line. */
function drawWeightChart(canvas, pts, goalLb) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  canvas.drawnWidth = w;
  canvas.redraw = () => drawWeightChart(canvas, pts, goalLb);
  if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute('height') || '150';
  const h = parseInt(canvas.dataset.h, 10);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const values = pts.map((p) => p.lb).concat(goalLb > 0 ? [goalLb] : []);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const margin = Math.max((hi - lo) * 0.1, 1);
  lo -= margin;
  hi += margin;
  const day = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  const first = day(pts[0].key);
  const span = Math.max(day(pts[pts.length - 1].key) - first, 1);

  ctx.font = '12px -apple-system, sans-serif';
  const label = (v) => LiftProgress.bodyWeight.numberText(Math.round(v));
  const left = Math.ceil(Math.max(ctx.measureText(label(hi)).width, ctx.measureText(label(lo)).width)) + 8;
  const top = 8;
  const bottom = h - 20;
  const right = w - 6;
  const x = (key) => left + ((day(key) - first) / span) * (right - left);
  const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);

  const muted = LiftAppearance.cssColor('var(--muted)');
  ctx.strokeStyle = LiftAppearance.cssColor('var(--rule)');
  ctx.lineWidth = 1;
  [lo, (lo + hi) / 2, hi].forEach((v) => {
    ctx.beginPath();
    ctx.moveTo(left, y(v));
    ctx.lineTo(right, y(v));
    ctx.stroke();
  });
  ctx.fillStyle = muted;
  ctx.textBaseline = 'middle';
  ctx.fillText(label(hi), 0, y(hi));
  ctx.fillText(label(lo), 0, y(lo));
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(shortLabel(pts[0].key), left, h - 4);
  const lastLabel = shortLabel(pts[pts.length - 1].key);
  ctx.fillText(lastLabel, right - ctx.measureText(lastLabel).width, h - 4);

  if (goalLb > 0) {
    ctx.save();
    ctx.strokeStyle = muted;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y(goalLb));
    ctx.lineTo(right, y(goalLb));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = muted;
    ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(t('Goal'), left + 2, y(goalLb) - 4);
  }

  const accent = LiftAppearance.cssColor('var(--accent)');
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(x(p.key), y(p.lb)) : ctx.moveTo(x(p.key), y(p.lb))));
  ctx.stroke();
  pts.forEach((p) => {
    ctx.beginPath();
    ctx.arc(x(p.key), y(p.lb), 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

const bwOneDecimal = (v) => String(Math.round(v * 10) / 10);

function showWeightForm(open) {
  $('#bw-form').classList.toggle('hidden', !open);
  $('#bw-actions').classList.toggle('hidden', open);
  if (!open) return;
  $('#bw-weight').value = '';
  const goalLb = bodyWeightGoal();
  $('#bw-goal').value = goalLb > 0 ? bwOneDecimal(goalLb) : '';
  $('#bw-weight').focus();
}

$('#bw-log').onclick = () => showWeightForm(true);
$('#bw-cancel').onclick = () => showWeightForm(false);
$('#bw-save').onclick = () => {
  // One weigh-in a day: logging again today replaces today's.
  const weight = LiftProgress.bodyWeight.typed($('#bw-weight').value);
  if (weight) {
    weights[todayKey()] = weight;
    save(KEY.weights, weights);
  }
  // Blank is no goal, as iOS stores 0 for none.
  const goalLb = LiftProgress.bodyWeight.typed($('#bw-goal').value);
  if (goalLb) save(KEY.bodyWeightGoal, goalLb);
  else { try { localStorage.removeItem(KEY.bodyWeightGoal); } catch (e) { /* nothing kept */ } }
  showWeightForm(false);
  render();
};

/* ---- progress photos ----
 *
 * In this browser's IndexedDB (progress.js), never in localStorage, a backup
 * or a coach's link. Picked with a plain file input, which on a phone also
 * offers the camera; the page itself asks for no camera permission. Each is
 * re-encoded by drawing it onto a canvas, which keeps the picture and leaves
 * every byte of its metadata behind, location included. */
const photoStore = (() => {
  try { return window.indexedDB ? LiftProgress.photos.store(window.indexedDB) : null; } catch (e) { return null; }
})();
let photoList = [];
const photoUrls = new Map();
let comparing = null;

const photoDay = (p) => LiftProgress.photos.day(p.dayKey);

async function refreshPhotos() {
  try {
    photoList = photoStore ? await photoStore.list() : [];
  } catch (e) {
    photoList = [];
  }
  const keep = new Set(photoList.map((p) => p.id));
  photoUrls.forEach((url, id) => {
    if (!keep.has(id)) { URL.revokeObjectURL(url); photoUrls.delete(id); }
  });
  photoList.forEach((p) => { if (!photoUrls.has(p.id)) photoUrls.set(p.id, URL.createObjectURL(p.blob)); });
  renderPhotos();
}

function renderPhotos() {
  $('#photos-status').textContent = photoStore ? '' : t("This browser can't keep photos.");
  $('#photos-add').disabled = !photoStore;
  const compare = $('#photos-compare');
  if (photoList.length >= 2) {
    const first = photoList[0];
    const last = photoList[photoList.length - 1];
    compare.textContent = t('Compare {first} with {last}', { first: photoDay(first), last: photoDay(last) });
    compare.onclick = () => openCompare(first.id, last.id);
    compare.classList.remove('hidden');
  } else {
    compare.classList.add('hidden');
  }
  const grid = $('#photos-grid');
  grid.innerHTML = '';
  photoList.forEach((p) => {
    const cell = el('figure', 'photo');
    const img = el('img');
    img.src = photoUrls.get(p.id);
    img.alt = t('Photo from {day}', { day: photoDay(p) });
    cell.appendChild(img);
    cell.appendChild(el('figcaption', 'muted small', photoDay(p)));
    // A button rather than iOS's long-press menu: a browser has no menu of
    // its own to put it in, and a long press there means "save image".
    const del = el('button', 'ghost small', t('Delete'));
    del.setAttribute('aria-label', t('Delete the photo from {day}', { day: photoDay(p) }));
    del.onclick = async () => {
      if (!confirm(t("Delete this photo?\n\nIt is only in this browser, so this can't be undone."))) return;
      try { await photoStore.remove(p.id); } catch (e) { /* listed again below */ }
      await refreshPhotos();
    };
    cell.appendChild(del);
    grid.appendChild(cell);
  });
}

/** A picture file as a JPEG no longer than 2048 px on its long side. */
async function reencodePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // naturalWidth and drawImage both follow the file's own orientation.
    const size = LiftProgress.photos.scaledSize(img.naturalWidth, img.naturalHeight);
    if (!size.width || !size.height) throw new Error('no picture');
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext('2d').drawImage(img, 0, 0, size.width, size.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob) throw new Error('not encoded');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function openPhotos() {
  openModal($('#photos'), $('#photos-title'));
  refreshPhotos();
}

function closePhotos() {
  closeModal($('#photos'));
  photoUrls.forEach((url) => URL.revokeObjectURL(url));
  photoUrls.clear();
  photoList = [];
  $('#photos-grid').innerHTML = '';
}

$('#bw-photos').onclick = openPhotos;

/* ---- tape measurements ----
 *
 * Thirteen sites, in inches (tape.js): stored in this browser as
 * `lift.tape`, in the backup file as `tape`, and sent to a coach only inside
 * a Send to Coach link, as `tm`. Today's fields first -- all optional, a blank
 * one is not measured, and saving again replaces today's reading -- then each
 * site's latest, and a site's last 90 days as a line. Shown, never graded:
 * no goal line, no colour. */
let tapeSite = null;

function openTape() {
  tapeSite = null;
  renderTape();
  openModal($('#tape'), $('#tape-title'));
}

function closeTape() { closeModal($('#tape')); }

function renderTape() {
  const tape = LiftTape.load(localStorage);
  const body = $('#tape-body');
  body.innerHTML = '';
  const today = tape[todayKey()] || {};

  body.appendChild(el('p', 'muted', t('Today, in inches. Leave a site blank if you didn\'t measure it.')));
  const grid = el('div', 'tapegrid');
  LiftTape.SITES.forEach((site) => {
    const label = el('label', 'tapefield');
    label.appendChild(el('span', null, site.label));
    const input = el('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.step = 'any';
    input.dataset.site = site.backup;
    input.value = today[site.backup] != null ? LiftTrainNumbers.text(today[site.backup]) : '';
    label.appendChild(input);
    grid.appendChild(label);
  });
  body.appendChild(grid);
  const saveTape = el('button', 'wide', t('Save'));
  saveTape.onclick = () => {
    const values = {};
    grid.querySelectorAll('input').forEach((i) => { values[i.dataset.site] = LiftTape.typed(i.value); });
    const fresh = LiftTape.load(localStorage);
    LiftTape.setDay(fresh, todayKey(), values);
    LiftTape.save(fresh, localStorage);
    renderTape();
    $('#tape-say').textContent = t('Saved.');
  };
  body.appendChild(saveTape);
  const say = el('p', 'muted small');
  say.id = 'tape-say';
  say.setAttribute('role', 'status');
  body.appendChild(say);

  const latest = LiftTape.latest(tape);
  if (latest.length) {
    body.appendChild(el('h3', 'platehead', t('Latest')));
    latest.forEach((l) => {
      const open = tapeSite === l.site.backup;
      const row = el('button', 'tapelatest' + (open ? ' on' : ''));
      row.type = 'button';
      row.setAttribute('aria-expanded', String(open));
      row.appendChild(el('span', null, l.site.label));
      row.appendChild(el('span', 'muted', `${LiftTape.text(l.inches)} \u00b7 ${shortLabel(l.day)}`));
      row.onclick = () => { tapeSite = open ? null : l.site.backup; renderTape(); };
      body.appendChild(row);
      if (!open) return;
      const pts = LiftTape.points(tape, l.site.backup, shiftDate(todayKey(), -90));
      if (pts.length < 2) {
        body.appendChild(el('p', 'muted small', t('One reading in the last 90 days. A line needs two.')));
        return;
      }
      const canvas = el('canvas', 'tapechart');
      canvas.setAttribute('height', '150');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', t('{site} over the last 90 days, in inches', { site: l.site.label }));
      body.appendChild(canvas);
      requestAnimationFrame(() => drawWeightChart(canvas, pts.map((p) => ({ key: p.key, lb: p.value })), 0));
    });
  }
  body.appendChild(el('p', 'muted small', LiftTape.FOOTER));
}

$('#bw-tape').onclick = openTape;
$('#tape-done').onclick = closeTape;
$('#photos-done').onclick = closePhotos;
$('#photos-add').onclick = () => $('#photos-file').click();
$('#photos-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !photoStore) return;
  try {
    await photoStore.add(await reencodePhoto(file), todayKey(), uid());
  } catch (err) {
    alert(t("That photo couldn't be added."));
  }
  await refreshPhotos();
};

function openCompare(beforeId, afterId) {
  comparing = { before: beforeId, after: afterId };
  $('#compare-split').value = '50';
  openModal($('#compare'), $('#compare-title'));
  renderCompare();
}

function renderCompare() {
  if (!comparing) return;
  ['before', 'after'].forEach((side) => {
    const pick = $(`#compare-${side}-pick`);
    pick.innerHTML = '';
    photoList.forEach((p) => {
      const option = el('option', null, photoDay(p));
      option.value = p.id;
      pick.appendChild(option);
    });
    pick.value = comparing[side];
    pick.onchange = () => { comparing[side] = pick.value; renderCompare(); };
    const photo = photoList.find((p) => p.id === comparing[side]);
    const img = $(`#compare-${side}`);
    img.src = photo ? photoUrls.get(photo.id) : '';
    img.alt = photo ? `${side === 'before' ? t('Before') : t('After')}: ${photoDay(photo)}` : '';
  });
  showSplit();
}

function showSplit() {
  const split = Number($('#compare-split').value);
  // The before photo covers the left `split` percent; the after shows beside it.
  $('#compare-before').style.clipPath = `inset(0 ${100 - split}% 0 0)`;
  $('#compare-line').style.left = `calc(${split}% - 1px)`;
  $('#compare-split').setAttribute('aria-valuetext', t('{n} percent before', { n: split }));
}

$('#compare-split').addEventListener('input', showSplit);
(() => {
  const frame = $('#compare-frame');
  const follow = (ev) => {
    const box = frame.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (ev.clientX - box.left) / Math.max(box.width, 1)));
    $('#compare-split').value = String(Math.round(f * 100));
    showSplit();
  };
  frame.addEventListener('pointerdown', (ev) => {
    frame.setPointerCapture(ev.pointerId);
    follow(ev);
  });
  frame.addEventListener('pointermove', (ev) => {
    if (frame.hasPointerCapture(ev.pointerId)) follow(ev);
  });
})();
$('#compare-done').onclick = () => { comparing = null; closeModal($('#compare')); };

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (!$('#compare').classList.contains('hidden')) { ev.preventDefault(); $('#compare-done').click(); }
  else if (!$('#photos').classList.contains('hidden')) { ev.preventDefault(); closePhotos(); }
  else if (!$('#tape').classList.contains('hidden')) { ev.preventDefault(); closeTape(); }
});

/* ---- muscles this week ---- */

let muscleIndex = null;

function renderMusclesWeek() {
  const card = $('#muscles-week');
  if (!exerciseLibrary && !libraryError) {
    // The library is the fallback that places a routine's exercises; counting
    // before it arrives would call them unplaced for a moment.
    card.innerHTML = '';
    card.appendChild(el('p', 'muted', t('Loading the exercise library...')));
    loadExerciseLibrary().then(() => { if (currentTab === 'train') renderMusclesWeek(); });
    return;
  }
  if (!muscleIndex || muscleIndex.from !== exerciseLibrary) {
    const lookup = LiftProgress.muscles.lookup(exerciseLibrary || []);
    muscleIndex = { from: exerciseLibrary, lookup, all: LiftProgress.muscles.all(lookup) };
  }
  const result = LiftProgress.muscles.tally(
    LiftProgress.muscles.loggedThisWeek(workouts, todayKey(), firstWeekday),
    muscleIndex.lookup, muscleIndex.all);

  card.innerHTML = '';
  if (!result.trained.length) {
    card.appendChild(el('p', 'muted', t('No working sets yet this week.')));
  } else {
    const most = result.trained[0].sets || 1;
    result.trained.forEach((row) => {
      const line = el('div', 'musclerow');
      line.appendChild(el('span', 'musclename', titleCase(row.muscle)));
      const track = el('span', 'muscletrack');
      track.setAttribute('aria-hidden', 'true');
      const fill = el('span', 'musclefill');
      fill.style.width = `max(4px, ${(row.sets / most) * 100}%)`;
      track.appendChild(fill);
      line.appendChild(track);
      const count = el('span', 'musclecount muted', String(row.sets));
      count.setAttribute('aria-label', tn('{count} set', '{count} sets', row.sets));
      line.appendChild(count);
      card.appendChild(line);
    });
  }
  if (result.untrained.length && result.trained.length) {
    card.appendChild(el('p', 'muted', t('No sets yet: {muscles}', { muscles: result.untrained.map(titleCase).join(', ') })));
  }
  if (result.unplacedSets > 0) {
    card.appendChild(el('p', 'muted', LiftProgress.muscles.unplacedText(result.unplacedSets)));
  }
}

/* ---- your year ---- */

function renderYear() {
  const card = $('#your-year');
  card.innerHTML = '';
  const today = todayKey();
  const counts = LiftProgress.year.setsByDay(workouts);
  const weeks = LiftProgress.year.weeks(counts, today, 53, firstWeekday);
  const total = LiftProgress.year.trainingDays(counts, today);
  card.appendChild(el('p', 'muted', LiftProgress.year.text(total)));

  const scroller = el('div', 'yearscroll');
  const grid = el('div', 'yeargrid');
  grid.setAttribute('role', 'img');
  grid.setAttribute('aria-label', tn('Training days over the last year: {count} day', 'Training days over the last year: {count} days', total));
  weeks.forEach((week) => week.forEach((d) => {
    grid.appendChild(el('i', d.isFuture ? 'sq future' : `sq l${d.level}`));
  }));
  scroller.appendChild(grid);
  card.appendChild(scroller);

  const key = el('div', 'yearkey muted small');
  key.setAttribute('aria-hidden', 'true');
  key.appendChild(el('span', null, t('Fewer sets')));
  [0, 1, 2, 3].forEach((l) => key.appendChild(el('i', `sq l${l}`)));
  key.appendChild(el('span', null, t('More')));
  card.appendChild(key);
  // Today is at the right-hand end; start there.
  requestAnimationFrame(() => { scroller.scrollLeft = scroller.scrollWidth; });
}


/* ---------------- calculator ---------------- */

const calc = { sex: 'male', activity: 1.55, goal: 0, protein: 0.8, fat: 0.25 };

function renderCalc() {
  chips($('#calc-sex'),
    [{ label: t('Male'), v: 'male' }, { label: t('Female'), v: 'female' }],
    (i) => calc.sex === i.v, (i) => { calc.sex = i.v; renderCalc(); });
  chips($('#calc-activity'), ACTIVITY.map(([label, v]) => ({ label, v })),
    (i) => calc.activity === i.v, (i) => { calc.activity = i.v; renderCalc(); });
  chips($('#calc-goal'), GOALS.map(([label, v]) => ({ label, v })),
    (i) => calc.goal === i.v, (i) => { calc.goal = i.v; renderCalc(); });
  chips($('#calc-protein'), PROTEIN.map(([label, v]) => ({ label, v })),
    (i) => calc.protein === i.v, (i) => { calc.protein = i.v; renderCalc(); });
  chips($('#calc-fat'), FAT.map(([label, v]) => ({ label, v })),
    (i) => calc.fat === i.v, (i) => { calc.fat = i.v; renderCalc(); });
  updateCalcResult();
}

function currentCalc() {
  const age = parseFloat($('#c-age').value);
  const weight = parseFloat($('#c-weight').value);
  const ft = parseFloat($('#c-ft').value);
  const inch = parseFloat($('#c-in').value) || 0;
  if (!age || !weight || !ft) return null;
  return calculateMacros(calc.sex, age, weight, ft * 12 + inch, calc.activity, calc.goal, calc.protein, calc.fat);
}

function updateCalcResult() {
  const out = $('#calc-result');
  out.innerHTML = '';
  const r = currentCalc();
  if (!r) {
    out.appendChild(el('p', 'muted', t('Enter age, weight and height to see your numbers.')));
    $('#calc-save').disabled = true;
    return;
  }
  $('#calc-save').disabled = false;
  const box = el('div');
  box.style.marginTop = '16px';
  const head = el('div', 'big', t('{kcal} kcal / day', { kcal: r.calories }));
  box.appendChild(head);
  [[t('Protein'), r.proteinG], [t('Fat'), r.fatG], [t('Carbs'), r.carbsG], [t('Fiber'), r.fiberG]].forEach(([k, v]) => {
    const row = el('div', 'result');
    row.appendChild(el('span', null, k));
    row.appendChild(el('span', null, `${v} g`));
    box.appendChild(row);
  });
  out.appendChild(box);
}

['c-age', 'c-weight', 'c-ft', 'c-in'].forEach((id) => {
  $('#' + id).addEventListener('input', updateCalcResult);
});

$('#calc-save').onclick = () => {
  const r = currentCalc();
  if (!r) return;
  goal = r;
  save(KEY.goal, goal);

  // The numbers that produced the goal are worth keeping: a coach reading a
  // 2,400 kcal target wants to know it came from a 210 lb 34-year-old, and the
  // weight is a genuine reading on a genuine day rather than a guess.
  const inch = parseFloat($('#c-in').value) || 0;
  profile = {
    sex: calc.sex,
    age: parseFloat($('#c-age').value),
    weightLb: parseFloat($('#c-weight').value),
    heightIn: parseFloat($('#c-ft').value) * 12 + inch,
  };
  save(KEY.profile, profile);
  weights[todayKey()] = profile.weightLb;
  save(KEY.weights, weights);

  showTab('home');
};
$('#calc-cancel').onclick = () => showTab('home');

/* ---------------- food ---------------- */

let foodDate = todayKey();
let formMeal = 'BREAKFAST';

function renderFood() {
  $('#food-date').textContent = dateLabel(foodDate);
  $('#food-next').disabled = foodDate === todayKey();

  const list = entriesFor(foodDate);
  const tot = totals(list);

  const sum = $('#food-summary');
  sum.innerHTML = '';
  if (goal) {
    const remaining = remainingFor(foodDate).calories;
    sum.appendChild(el('div', 'big', remaining >= 0 ? t('{kcal} kcal left', { kcal: remaining }) : t('{kcal} kcal over', { kcal: -remaining })));
    sum.appendChild(el('p', 'muted', t('{eaten} of {goal}', { eaten: tot.calories, goal: goal.calories })));
    bar(sum, t('Protein'), tot.proteinG, goal.proteinG);
    bar(sum, t('Fat'), tot.fatG, goal.fatG);
    bar(sum, t('Carbs'), tot.carbsG, goal.carbsG);
    bar(sum, t('Fiber'), tot.fiberG, goal.fiberG);
  } else {
    sum.appendChild(el('p', 'muted', t('Set a goal on the Home tab and it will show up here.')));
  }
  nutrientRows(sum, list);

  // recent, deduplicated by name
  const seen = new Map();
  [...food].sort((a, b) => (b.loggedAt || 0) - (a.loggedAt || 0))
    .forEach((e) => { const k = e.name.trim().toLowerCase(); if (!seen.has(k)) seen.set(k, e); });
  chips($('#recent-chips'), [...seen.values()].slice(0, 10).map((e) => ({ label: e.name, e })),
    () => false,
    (item) => {
      food.push({ ...item.e, id: uid(), date: foodDate, loggedAt: Date.now(), meal: guessMeal() });
      save(KEY.food, food);
      render();
    }, { toggle: false });

  const out = $('#food-list');
  out.innerHTML = '';
  if (!list.length) {
    out.appendChild(el('p', 'muted', t('Nothing logged on this day.')));
    return;
  }
  MEALS.forEach((meal) => {
    const forMeal = list.filter((e) => mealOf(e) === meal);
    if (!forMeal.length) return;
    const head = el('div', 'mealhead');
    head.appendChild(el('span', null, MEAL_LABEL[meal]));
    head.appendChild(el('span', null, `${totals(forMeal).calories} kcal`));
    out.appendChild(head);
    forMeal.forEach((e) => {
      const row = el('div', 'entry editable');
      // The row opens the entry for editing; the x still deletes.
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', t('Edit {name}', { name: e.name }));
      row.onclick = () => openFoodEdit(e.id);
      row.onkeydown = (ev) => {
        if (ev.target === row && (ev.key === 'Enter' || ev.key === ' ')) {
          ev.preventDefault();
          openFoodEdit(e.id);
        }
      };
      const info = el('div');
      const amount = FoodAmount.amountText(e, servingUnitKey());
      info.appendChild(el('div', null, amount ? `${e.name} - ${amount}` : e.name));
      info.appendChild(el('div', 'muted',
        t('{kcal} kcal - P {p} - F {f} - C {c} - Fib {fib}', { kcal: mul(e, 'calories'), p: mul(e, 'proteinG'), f: mul(e, 'fatG'), c: mul(e, 'carbsG'), fib: mul(e, 'fiberG') })));
      const extras = LiftNutrients.entryLine(e);
      if (extras) info.appendChild(el('div', 'muted small', extras));
      row.appendChild(info);
      const x = el('button', 'x', '\u00d7');
      // Mutate the live array in place rather than rebinding `food` to a
      // new one. `food` is `let`, and anything that captured it -- a closure,
      // a published reference -- would keep pointing at the abandoned array
      // forever, silently. window.food was exactly that bug: an import after
      // any delete wrote a stale array over storage, losing every entry
      // logged since. Nothing is published by value now, and in-place
      // mutation keeps it that way.
      x.setAttribute('aria-label', t('Delete {name}', { name: e.name }));
      x.onclick = (ev) => {
        ev.stopPropagation();
        const i = food.findIndex((f) => f.id === e.id);
        if (e.id === editingFoodId) closeFoodForm();
        if (i !== -1) food.splice(i, 1);
        save(KEY.food, food);
        render();
      };
      row.appendChild(x);
      out.appendChild(row);
    });
  });
}

function guessMeal() {
  const h = new Date().getHours();
  if (h < 11) return 'BREAKFAST';
  if (h < 15) return 'LUNCH';
  if (h < 21) return 'DINNER';
  return 'SNACK';
}

$('#food-prev').onclick = () => { foodDate = shiftDate(foodDate, -1); render(); };
$('#food-next').onclick = () => { foodDate = shiftDate(foodDate, 1); render(); };

/* Food is logged by weight. The unit is the person's preference -- grams or
 * ounces -- and matches `servingUnit` in LIFT iOS and LIFT Android so a
 * backup carries it between them. Grams are canonical on the wire either way.
 *
 * Servings are gone as something you type. Entries logged before this still
 * carry one and still render from it, because there is no honest way to turn
 * "2 servings" into grams after the fact. */
let foodPer100 = null;

const servingUnitKey = () => (settings.servingUnit === 'ounces' ? 'oz' : 'g');

/* A recipe's total weight, in grams, or null when blank or not a positive
 * number. Null is a real answer: an unweighed recipe keeps working by
 * servings, and a zero would be a dish that weighs nothing. */
function recipeWeightGrams() {
  const typed = parseFloat($('#r-weight').value);
  if (!isFinite(typed) || typed <= 0) return null;
  return FoodAmount.UNITS[servingUnitKey()].toGrams(typed);
}

/* The recipe form's unit chips. They change the same person-level setting the
 * food form does -- one preference, as in LIFT iOS -- and carry the weight
 * across the switch rather than reinterpreting the number, so 1200 g becomes
 * 42.3 oz and never 1200 oz. */
function renderRecipeWeightUnit() {
  chips($('#r-weight-mode'),
    [{ label: t('Grams'), u: 'grams' }, { label: t('Ounces'), u: 'ounces' }],
    (i) => i.u === (settings.servingUnit || 'grams'),
    (i) => {
      const before = recipeWeightGrams();
      settings.servingUnit = i.u;
      save(KEY.settings, settings);
      if (before) {
        $('#r-weight').value = FoodAmount.trim(FoodAmount.UNITS[servingUnitKey()].fromGrams(before));
      }
      renderRecipeWeightUnit();
      render();
    });
  $('#r-weight-label').textContent = t('Total weight ({unit})', { unit: FoodAmount.UNITS[servingUnitKey()].abbreviation });
  renderRecipeWeightEach();
}

/* "4 servings · 300 g each", when both numbers are known. The point of the
 * field: a count says how many portions exist, not how much is on the scale. */
function renderRecipeWeightEach() {
  const grams = recipeWeightGrams();
  const count = parseFloat($('#r-servings').value);
  const out = $('#r-weight-each');
  if (!grams || !(count > 0)) { out.textContent = ''; return; }
  const unit = FoodAmount.UNITS[servingUnitKey()];
  out.textContent = tn('{count} serving', '{count} servings', count) + ' \u00B7 '
    + t('{amount} {unit} each', { amount: FoodAmount.trim(unit.fromGrams(grams / count)), unit: unit.abbreviation });
}

/* The entry being edited, or null when the form is adding one. An edit
 * replaces the entry in place -- same id, date and loggedAt -- rather than
 * pushing a copy, which is all the recent chips can do. */
let editingFoodId = null;

function editingFood() {
  return editingFoodId ? food.find((f) => f.id === editingFoodId) || null : null;
}

/** A weighed entry edits by weight and a drink by volume; an older
 *  serving-based one by servings. */
function editingByServings() {
  const e = editingFood();
  return !!e && !(FoodAmount.baseAmount(e) > 0);
}

/** A drink logged with its volume (`amountMl`) edits by volume. One logged
 *  before that has no volume to correct and edits by servings, as it always did. */
function editingDrink() {
  return FoodAmount.isDrink(editingFood());
}

function closeFoodForm() {
  $('#food-form').classList.add('hidden');
  editingFoodId = null;
  resetBarcodeForm();
}

/* The food form opened for a barcode: { mode, barcode, perMilliliter,
 * serving, source }, or null for the ordinary form. `mode` is 'log' (a food
 * that was found), 'unknown' (enter it once: logged and remembered) or
 * 'remember' (correcting what is remembered: nothing is logged). */
let barcodeForm = null;

const BARCODE_FIELDS = {
  calories: '#f-cal', proteinG: '#f-p', fatG: '#f-f', carbsG: '#f-c', fiberG: '#f-fib',
  saturatedFatG: '#f-sat', sugarG: '#f-sugar', sodiumMg: '#f-sodium',
};

function resetBarcodeForm() {
  barcodeForm = null;
  Object.values(BARCODE_FIELDS).forEach((sel) => { $(sel).readOnly = false; });
  ['#f-meal', '#f-meal-label', '#f-amount-box'].forEach((sel) => $(sel).classList.remove('hidden'));
  $('#f-save').disabled = false;
}

function openBarcodeForm(mode, barcode, hit) {
  openFoodForm(null);
  barcodeForm = {
    mode, barcode,
    perMilliliter: !!(hit && hit.perMilliliter),
    serving: (hit && hit.serving) || null,
    source: hit ? hit.source : '',
  };
  $('#f-title').textContent = mode === 'remember' ? t('Edit remembered food') : t('Add food');
  $('#f-name').value = hit ? hit.name : '';
  Object.entries(BARCODE_FIELDS).forEach(([field, sel]) => {
    const v = hit ? hit.per100[field] : null;
    $(sel).value = v == null ? '' : v;
    // A drink cannot be corrected into a per-100 g food, so it is shown only.
    $(sel).readOnly = barcodeForm.perMilliliter;
  });
  const unit = LiftBarcodeFood.unit(servingUnitKey(), barcodeForm.perMilliliter);
  $('#f-amount').value = FoodAmount.trim(unit.fromBase(barcodeForm.serving || 100));
  if (mode === 'remember') {
    ['#f-meal', '#f-meal-label', '#f-amount-box'].forEach((sel) => $(sel).classList.add('hidden'));
  }
  renderMoreSummary();
  renderMealChips();
  renderFoodUnit(null);
  renderFoodPreview();
}

/** The amount in the form, in grams or milliliters, or null. */
function barcodeAmount() {
  const entered = parseFloat($('#f-amount').value);
  if (!isFinite(entered) || entered <= 0) return null;
  return LiftBarcodeFood.unit(servingUnitKey(), barcodeForm.perMilliliter).toBase(entered);
}

/** What saving would write, or null while something needed is missing. */
function barcodeDraft() {
  const name = $('#f-name').value.trim();
  const typed = typedMacros();
  // Remembering needs all four macros, as the backup format does.
  const remembered = barcodeForm.mode === 'log' ? null : LiftBarcodeFood.per100FromTyped(typed);
  if (!name || (barcodeForm.mode !== 'log' && !remembered) || typed.calories == null) return null;
  const amount = barcodeForm.mode === 'remember' ? null : barcodeAmount();
  if (barcodeForm.mode !== 'remember' && amount == null) return null;
  return { name, typed, remembered, amount };
}

function barcodeEntry(draft) {
  return LiftBarcodeFood.entry({
    name: draft.name, per100: draft.typed, amount: draft.amount,
    perMilliliter: barcodeForm.perMilliliter, unitKey: servingUnitKey(),
  });
}

function saveBarcodeForm() {
  const draft = barcodeDraft();
  if (!draft) return;
  const { mode, barcode, serving } = barcodeForm;
  if (draft.remembered) {
    rememberedBarcodes = LiftRemembered.remember(rememberedBarcodes, {
      code: barcode.code, name: draft.name, per100g: draft.remembered, servingGrams: serving, now: Date.now(),
    });
    save(KEY.rememberedBarcodes, rememberedBarcodes);
  }
  if (mode !== 'remember') {
    food.push({ id: uid(), ...barcodeEntry(draft), date: foodDate, loggedAt: Date.now(), meal: formMeal });
    save(KEY.food, food);
  }
  closeFoodForm();
  // After a correction, back to the food so it can be logged.
  if (mode === 'remember') {
    $('#food-search').classList.remove('hidden');
    showBarcode(barcode);
  }
  render();
}

/** The nutrient fields' labels, per 100 ml for a drink and per 100 g for a food. */
function setPer100Labels(drink) {
  const labels = drink
    ? [t('Calories (per 100 ml)'), t('Protein (g/100ml)'), t('Fat (g/100ml)'), t('Carbs (g/100ml)'), t('Fiber (g/100ml)'),
      t('Sat fat (g/100ml)'), t('Sugar (g/100ml)'), t('Sodium (mg/100ml)')]
    : [t('Calories (per 100 g)'), t('Protein (g/100g)'), t('Fat (g/100g)'), t('Carbs (g/100g)'), t('Fiber (g/100g)'),
      t('Sat fat (g/100g)'), t('Sugar (g/100g)'), t('Sodium (mg/100g)')];
  ['#f-cal-label', '#f-p-label', '#f-f-label', '#f-c-label', '#f-fib-label', '#f-sat-label', '#f-sugar-label', '#f-sodium-label']
    .forEach((sel, i) => { $(sel).textContent = labels[i]; });
}

function renderBarcodeUnit() {
  const drink = barcodeForm.perMilliliter;
  const logs = barcodeForm.mode !== 'remember';
  $('#f-mode').classList.toggle('hidden', !logs);
  $('#f-mode-label').classList.toggle('hidden', !logs);
  chips($('#f-mode'),
    drink ? [{ label: t('Milliliters'), u: 'grams' }, { label: t('Fluid ounces'), u: 'ounces' }]
      : [{ label: t('Grams'), u: 'grams' }, { label: t('Ounces'), u: 'ounces' }],
    (i) => i.u === (settings.servingUnit || 'grams'),
    (i) => {
      const before = barcodeAmount();
      settings.servingUnit = i.u;
      save(KEY.settings, settings);
      if (before) {
        $('#f-amount').value = FoodAmount.trim(LiftBarcodeFood.unit(servingUnitKey(), drink).fromBase(before));
      }
      renderBarcodeUnit();
      renderFoodPreview();
      render();
    });
  $('#f-amount-label').textContent = t('Amount ({unit})', { unit: LiftBarcodeFood.unit(servingUnitKey(), drink).abbreviation });
  setPer100Labels(drink);
  const number = t('Barcode {code}', { code: barcodeForm.barcode.printed });
  $('#f-basis-note').textContent = barcodeForm.mode === 'unknown'
    ? t('LIFT doesn\u2019t know this barcode yet. Enter it once and LIFT will remember it.') + ' ' + number
    : barcodeForm.source || number;
}

function openFoodForm(prefill) {
  editingFoodId = null;
  resetBarcodeForm();
  $('#f-title').textContent = t('Add food');
  $('#f-save').textContent = t('Save');
  $('#food-form').classList.remove('hidden');
  $('#food-search').classList.add('hidden');
  formMeal = guessMeal();

  // Only a hit carrying per-100 g values can be prefilled. One that lists a
  // serving size and nothing else has numbers on a basis this form does not
  // use, and quietly treating them as per-100 g is how a portion becomes a
  // reading off the side of the packet.
  foodPer100 = prefill ? (prefill.per100 || null) : null;

  $('#f-name').value = prefill ? prefill.name : '';
  $('#f-amount').value = FoodAmount.trim(
    FoodAmount.UNITS[servingUnitKey()].fromGrams(100)
  );

  const from = foodPer100;
  $('#f-cal').value = from ? from.calories : '';
  $('#f-p').value = from ? from.proteinG : '';
  $('#f-f').value = from ? from.fatG : '';
  $('#f-c').value = from ? from.carbsG : '';
  $('#f-fib').value = from ? from.fiberG : '';
  setDetailFields(from);
  $('#f-more').open = false;

  renderMealChips();
  renderFoodUnit(prefill);
  renderFoodPreview();
}

function openFoodEdit(id) {
  const e = food.find((f) => f.id === id);
  if (!e) return;
  openFoodForm(null);
  editingFoodId = id;
  $('#f-title').textContent = t('Edit entry');
  $('#f-save').textContent = t('Save changes');
  formMeal = mealOf(e);

  // A drink's name ends in its volume; the amount field holds that, so the name
  // is shown without it and written back with the new one.
  $('#f-name').value = FoodAmount.isDrink(e) && FoodAmount.nameCarriesAmount(e) ? FoodAmount.stripAmount(e.name) : e.name;
  // Blank where the entry has no value -- never a zero it did not have.
  const show = (v) => (v == null || v === '' || !isFinite(Number(v)) ? '' : v);
  const per100 = FoodAmount.per100From(e);
  const values = per100 || e;
  $('#f-amount').value = FoodAmount.isDrink(e)
    ? FoodAmount.trim(FoodAmount.DRINK_UNITS[servingUnitKey()].fromBase(Number(e.amountMl)))
    : per100
      ? FoodAmount.trim(FoodAmount.UNITS[servingUnitKey()].fromGrams(Number(e.amountGrams)))
      : (e.servings || 1);
  $('#f-cal').value = show(values.calories);
  $('#f-p').value = show(values.proteinG);
  $('#f-f').value = show(values.fatG);
  $('#f-c').value = show(values.carbsG);
  $('#f-fib').value = show(values.fiberG);
  setDetailFields(values);

  renderMealChips();
  renderFoodUnit(null);
  renderFoodPreview();
  $('#f-name').focus();
}

/** The macro fields as typed, null where blank. Read as decimals: an entry
 *  opened for editing can carry 12.5 g, and truncating it would change a
 *  value nobody touched. */
function typedMacros() {
  const read = (sel) => {
    const raw = $(sel).value.trim();
    const n = parseFloat(raw);
    return raw === '' || !isFinite(n) ? null : n;
  };
  return {
    calories: read('#f-cal'), proteinG: read('#f-p'), fatG: read('#f-f'),
    carbsG: read('#f-c'), fiberG: read('#f-fib'),
    ...typedDetails(),
  };
}

/* The "More nutrients" fields. Blank stays blank both ways: an unknown value
 * prefills empty, and an empty field reads back as null -- never 0. Prefilled
 * at the precision they are stored to, one decimal and whole milligrams. */
const DETAIL_INPUTS = { saturatedFatG: '#f-sat', sugarG: '#f-sugar', sodiumMg: '#f-sodium' };

function setDetailFields(values) {
  LiftNutrients.FIELDS.forEach((field) => {
    const v = values ? LiftNutrients.value(values[field]) : null;
    $(DETAIL_INPUTS[field]).value = v == null ? '' : LiftNutrients.roundField(field, v);
  });
  renderMoreSummary();
}

function typedDetails() {
  const out = {};
  LiftNutrients.FIELDS.forEach((field) => {
    out[field] = LiftNutrients.parseField($(DETAIL_INPUTS[field]).value);
  });
  return out;
}

/* Says how many are filled while the disclosure is closed, so a prefilled
 * sodium figure is not hidden behind a plain "More nutrients". */
function renderMoreSummary() {
  const filled = Object.values(typedDetails()).filter((v) => v != null).length;
  $('#f-more-summary').textContent = filled ? t('More nutrients \u00b7 {n} filled', { n: filled }) : t('More nutrients');
}

/** What saving the edit form would write, or null if it cannot be saved. */
function editedFields() {
  const e = editingFood();
  if (!e) return null;
  if (editingByServings()) {
    return FoodAmount.editServings(e, typedMacros(), parseFloat($('#f-amount').value));
  }
  if (editingDrink()) {
    // The same arithmetic as a weight: the figures scale by new over old.
    const ml = FoodAmount.editedMilliliters(e, $('#f-amount').value, servingUnitKey());
    const out = FoodAmount.editWeighed(e, typedMacros(), ml);
    return out && { servings: 1, amountMl: ml, ...out };
  }
  const grams = FoodAmount.editedGrams(e, $('#f-amount').value, servingUnitKey());
  const out = FoodAmount.editWeighed(e, typedMacros(), grams);
  return out && { servings: 1, amountGrams: grams, ...out };
}

/* The macro fields are always per 100 g, and say so. Leaving them as a bare
 * "Calories" is how someone logs 100 g of chicken as a whole breast. */
function renderFoodUnit(prefill) {
  if (barcodeForm) { renderBarcodeUnit(); return; }
  const byServings = editingByServings();
  $('#f-mode').classList.toggle('hidden', byServings);
  $('#f-mode-label').classList.toggle('hidden', byServings);
  if (byServings) {
    $('#f-amount-label').textContent = t('Servings');
    $('#f-cal-label').textContent = t('Calories (per serving)');
    $('#f-p-label').textContent = t('Protein (g/serving)');
    $('#f-f-label').textContent = t('Fat (g/serving)');
    $('#f-c-label').textContent = t('Carbs (g/serving)');
    $('#f-fib-label').textContent = t('Fiber (g/serving)');
    $('#f-sat-label').textContent = t('Sat fat (g/serving)');
    $('#f-sugar-label').textContent = t('Sugar (g/serving)');
    $('#f-sodium-label').textContent = t('Sodium (mg/serving)');
    $('#f-basis-note').textContent = t('This entry was logged by the serving, '
      + 'so it stays that way: macros for one serving, then how many you had.');
    return;
  }
  if (editingDrink()) {
    chips($('#f-mode'),
      [{ label: t('Milliliters'), u: 'grams' }, { label: t('Fluid ounces'), u: 'ounces' }],
      (i) => i.u === (settings.servingUnit || 'grams'),
      (i) => {
        const before = FoodAmount.editedMilliliters(editingFood(), $('#f-amount').value, servingUnitKey());
        settings.servingUnit = i.u;
        save(KEY.settings, settings);
        // The volume carries across the unit change, as a weight does.
        if (before) $('#f-amount').value = FoodAmount.trim(FoodAmount.DRINK_UNITS[servingUnitKey()].fromBase(before));
        renderFoodUnit(prefill);
        renderFoodPreview();
        render();
      });
    $('#f-amount-label').textContent = t('Amount ({unit})', { unit: FoodAmount.DRINK_UNITS[servingUnitKey()].abbreviation });
    setPer100Labels(true);
    $('#f-basis-note').textContent = t('Macros as they read per 100 ml, then the amount you actually drank.');
    return;
  }
  chips($('#f-mode'),
    [{ label: t('Grams'), u: 'grams' }, { label: t('Ounces'), u: 'ounces' }],
    (i) => i.u === (settings.servingUnit || 'grams'),
    (i) => {
      const editing = editingFood();
      const before = editing
        ? FoodAmount.editedGrams(editing, $('#f-amount').value, servingUnitKey())
        : amountInGrams();
      settings.servingUnit = i.u;
      save(KEY.settings, settings);
      // Carry the weight across the unit change rather than reinterpreting
      // the number, so switching to ounces mid-entry does not turn 175 g into
      // 175 oz. It is preserved only to the precision ounces display, one
      // decimal -- 175 g becomes 6.2 oz, which is 175.8 g and one more
      // calorie. Showing 6.17466 oz to avoid that would be worse.
      if (before) {
        $('#f-amount').value = FoodAmount.trim(
          FoodAmount.UNITS[servingUnitKey()].fromGrams(before)
        );
      }
      renderFoodUnit(prefill);
      renderFoodPreview();
      render();
    });

  const unit = FoodAmount.UNITS[servingUnitKey()];
  $('#f-amount-label').textContent = t('Amount ({unit})', { unit: unit.abbreviation });
  $('#f-cal-label').textContent = t('Calories (per 100 g)');
  // Short enough not to wrap onto two lines at phone width, which knocked
  // the paired fields out of alignment. The note above carries the long form.
  $('#f-p-label').textContent = t('Protein (g/100g)');
  $('#f-f-label').textContent = t('Fat (g/100g)');
  $('#f-c-label').textContent = t('Carbs (g/100g)');
  $('#f-fib-label').textContent = t('Fiber (g/100g)');
  $('#f-sat-label').textContent = t('Sat fat (g/100g)');
  $('#f-sugar-label').textContent = t('Sugar (g/100g)');
  $('#f-sodium-label').textContent = t('Sodium (mg/100g)');

  $('#f-basis-note').textContent = prefill && !foodPer100
    ? t('This product only lists a serving size, so its macros could not be '
      + 'filled in here. Enter them as they read per 100 g.')
    : t('Macros as they read per 100 g, then the amount you actually ate.');
}

/* What the entry will actually count as, shown before it is committed.
 *
 * The iPhone's food search and both watches have always shown this while you
 * set the amount; the two hand-entry forms made you save first and find out
 * afterwards. Seeing 219 kcal appear as you type 175 g is also how a typo in
 * the per-100 g numbers becomes obvious at entry rather than in the day's
 * total. */
function renderFoodPreview() {
  const box = $('#f-preview');
  if (!box) return;

  if (barcodeForm) {
    const draft = barcodeDraft();
    $('#f-save').disabled = !draft;
    const entry = draft && draft.amount ? barcodeEntry(draft) : null;
    if (!entry) { box.textContent = ''; return; }
    const unit = LiftBarcodeFood.unit(servingUnitKey(), barcodeForm.perMilliliter);
    const extras = LiftNutrients.entryLine(entry);
    box.textContent = t('{amount} = {kcal} kcal - P {p} - F {f} - C {c} - Fib {fib}', { amount: `${FoodAmount.trim(unit.fromBase(draft.amount))} ${unit.abbreviation}`, kcal: entry.calories, p: entry.proteinG, f: entry.fatG, c: entry.carbsG, fib: entry.fiberG })
      + (extras ? ` \u00b7 ${extras}` : '');
    return;
  }

  if (editingFood()) {
    const f = editedFields();
    if (!f) { box.textContent = ''; return; }
    const total = (field) => mul(f, field);
    const amount = FoodAmount.amountText(f, servingUnitKey());
    const extras = LiftNutrients.entryLine(f);
    box.textContent = t('{amount} = {kcal} kcal - P {p} - F {f} - C {c} - Fib {fib}', { amount: amount || t('1 serving'), kcal: total('calories'), p: total('proteinG'), f: total('fatG'), c: total('carbsG'), fib: total('fiberG') })
      
      
      + (extras ? ` \u00b7 ${extras}` : '');
    return;
  }

  const grams = amountInGrams();
  const calories = parseInt($('#f-cal').value, 10);
  if (grams == null || isNaN(calories)) {
    box.textContent = '';
    return;
  }

  const scaled = FoodAmount.scaleFrom100g({
    calories,
    proteinG: parseInt($('#f-p').value, 10) || 0,
    fatG: parseInt($('#f-f').value, 10) || 0,
    carbsG: parseInt($('#f-c').value, 10) || 0,
    fiberG: parseInt($('#f-fib').value, 10) || 0,
    ...typedDetails(),
  }, grams);
  if (!scaled) { box.textContent = ''; return; }
  const extras = LiftNutrients.entryLine(scaled);

  const unit = FoodAmount.UNITS[servingUnitKey()];
  const shown = FoodAmount.trim(unit.fromGrams(grams)) + ' ' + unit.abbreviation;
  box.textContent = t('{amount} = {kcal} kcal - P {p} - F {f} - C {c} - Fib {fib}', { amount: shown, kcal: scaled.calories, p: scaled.proteinG, f: scaled.fatG, c: scaled.carbsG, fib: scaled.fiberG })
    
    + (extras ? ` \u00b7 ${extras}` : '');
}

/** The amount currently in the form, in grams. Null if it isn't a weight. */
function amountInGrams() {
  const entered = parseFloat($('#f-amount').value);
  if (!isFinite(entered) || entered <= 0) return null;
  return FoodAmount.UNITS[servingUnitKey()].toGrams(entered);
}

function renderMealChips() {
  chips($('#f-meal'), MEALS.map((m) => ({ label: MEAL_LABEL[m], m })),
    (i) => i.m === formMeal, (i) => { formMeal = i.m; renderMealChips(); });
}

// Every field the preview reads, so it never shows a total for numbers that
// are no longer on screen.
['#f-name', '#f-amount', '#f-cal', '#f-p', '#f-f', '#f-c', '#f-fib', '#f-sat', '#f-sugar', '#f-sodium'].forEach((sel) => {
  $(sel).addEventListener('input', renderFoodPreview);
});
['#f-sat', '#f-sugar', '#f-sodium'].forEach((sel) => {
  $(sel).addEventListener('input', renderMoreSummary);
});

$('#food-add').onclick = () => openFoodForm(null);
$('#f-cancel').onclick = closeFoodForm;

$('#f-save').onclick = () => {
  if (barcodeForm) { saveBarcodeForm(); return; }
  const name = $('#f-name').value.trim();

  if (editingFoodId) {
    const i = food.findIndex((f) => f.id === editingFoodId);
    if (i === -1) { closeFoodForm(); render(); return; }
    const fields = editedFields();
    if (!name || !fields) return;
    // In place, keeping id, date, loggedAt and anything else the entry
    // carries -- a backup from the phone can hold keys this form never shows.
    // A drink's name ends in its volume, so it follows the volume.
    const drinkName = FoodAmount.isDrink(food[i]) && FoodAmount.nameCarriesAmount(food[i]);
    const savedName = drinkName ? FoodAmount.drinkName(name, fields.amountMl, servingUnitKey()) : name;
    const updated = { ...food[i], ...fields, name: savedName, meal: formMeal };
    [...FoodAmount.FIELDS, ...FoodAmount.DETAILS].forEach((field) => {
      if (updated[field] === undefined) delete updated[field];
    });
    food[i] = updated;
    save(KEY.food, food);
    closeFoodForm();
    render();
    return;
  }

  const calories = parseInt($('#f-cal').value, 10);
  const grams = amountInGrams();
  if (!name || isNaN(calories) || grams == null) return;

  // Stored the way the native apps store it: the gram amount is
  // authoritative, servings is 1, and the macros are already the totals for
  // this amount. `totals()` multiplies by servings, so a 1 leaves them be.
  const totalsForAmount = FoodAmount.scaleFrom100g({
    calories,
    proteinG: parseInt($('#f-p').value, 10) || 0,
    fatG: parseInt($('#f-f').value, 10) || 0,
    carbsG: parseInt($('#f-c').value, 10) || 0,
    fiberG: parseInt($('#f-fib').value, 10) || 0,
    // Absent when blank, and scaled to the amount when not, like the macros.
    ...typedDetails(),
  }, grams);
  if (!totalsForAmount) return;

  food.push({
    id: uid(), name,
    servings: 1,
    amountGrams: grams,
    ...totalsForAmount,
    date: foodDate, loggedAt: Date.now(), meal: formMeal,
  });
  save(KEY.food, food);
  closeFoodForm();
  render();
};

/* ---------------- food search ----------------
 *
 * A name goes to Open Food Facts. A barcode never leaves the browser: what
 * was remembered, then the USDA database this site serves (branded-foods.js). */

$('#food-search-open').onclick = () => {
  $('#food-search').classList.remove('hidden');
  closeFoodForm();
  $('#fs-query').focus();
};
$('#fs-cancel').onclick = () => { searchTurn += 1; $('#food-search').classList.add('hidden'); };

/* A slow answer must not land on top of a newer search. */
let searchTurn = 0;

let brandedManifest = null;
function brandedFoodsManifest() {
  if (!brandedManifest) {
    brandedManifest = fetch('branded-foods.json')
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      // Cleared so the next lookup tries again, once there is signal.
      .catch((e) => { brandedManifest = null; throw e; });
  }
  return brandedManifest;
}

let brandedFoods = null;
function brandedFoodsReady(onDownload) {
  if (!brandedFoods) {
    brandedFoods = brandedFoodsManifest()
      .then((manifest) => LiftBrandedFoods.load({
        manifest, fetch: (url) => fetch(url), caches: window.caches,
        onDownload: () => onDownload(manifest),
      }))
      .catch((e) => { brandedFoods = null; throw e; });
  }
  return brandedFoods;
}

/** What a food the person remembered looks like on screen and in the form. */
const rememberedHit = (mine) => ({
  name: LiftBarcodeFood.displayName(mine.name, mine.brand), per100: mine.per100g,
  serving: mine.servingGrams || null, perMilliliter: false,
  source: t('A food you entered.'), remembered: true,
});

/** The same for a USDA product, from a barcode or from a name. */
const usdaHit = (product, foods) => ({
  name: LiftBarcodeFood.displayName(product.name, product.brand), per100: product.per100,
  serving: product.serving, perMilliliter: product.perMilliliter,
  source: t('USDA branded foods, {month}', { month: LiftBarcodeFood.month(foods.released, LiftI18n.dateLocale()) }),
});

/** { hit } for a food, {} for a code nothing knows, { unavailable: true } when
 *  the database could not be had. */
async function lookUpBarcode(barcode, onDownload) {
  const mine = LiftRemembered.find(rememberedBarcodes, barcode.code);
  if (mine) return { hit: rememberedHit(mine) };
  try {
    const foods = await brandedFoodsReady(onDownload);
    const product = await foods.find(barcode.code);
    if (!product) return {};
    return { hit: usdaHit(product, foods) };
  } catch (e) {
    console.warn('food database', e);
    return { unavailable: true };
  }
}

const downloadingText = (manifest) => t('Getting the food database ({size} MB). This happens once.',
  { size: Math.round(manifest.gz.bytes / 1e6) });
const unavailableText = () => t('Couldn\u2019t get the food database. Check your connection and try again.');

/** A food this device knows, as a row that logs it when tapped or opened with
 *  Enter: its name, its figures and where they come from. The same for a barcode
 *  and for a name. */
function hitRow(hit, log) {
  const row = el('div', 'entry');
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  const info = el('div');
  info.appendChild(el('div', null, hit.name));
  const per = hit.per100;
  info.appendChild(el('div', 'muted', t('{kcal} kcal, {basis} - P {p} - F {f} - C {c}', {
    kcal: Math.round(per.calories), basis: hit.perMilliliter ? t('per 100 ml') : t('per 100 g'),
    p: Math.round(per.proteinG), f: Math.round(per.fatG), c: Math.round(per.carbsG),
  })));
  info.appendChild(el('div', 'muted small', hit.source));
  row.appendChild(info);
  row.onclick = log;
  row.onkeydown = (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); log(); }
  };
  return row;
}

async function showBarcode(barcode) {
  const box = $('#fs-results');
  const turn = ++searchTurn;
  const say = (words) => { box.innerHTML = ''; box.appendChild(el('p', 'muted', words)); };
  say(t('Searching...'));
  const found = await lookUpBarcode(barcode, (manifest) => { if (turn === searchTurn) say(downloadingText(manifest)); });
  if (turn !== searchTurn) return;

  const button = (words, run) => {
    const b = el('button', 'ghost', words);
    b.onclick = run;
    return b;
  };
  const hit = found.hit;
  if (!hit) {
    say(found.unavailable ? unavailableText()
      : t('LIFT doesn\u2019t know this barcode yet. Enter it once and LIFT will remember it.'));
    box.appendChild(button(t('Enter this food'), () => openBarcodeForm('unknown', barcode, null)));
    return;
  }

  box.innerHTML = '';
  box.appendChild(hitRow(hit, () => openBarcodeForm('log', barcode, hit)));

  const actions = el('div', 'row');
  if (!hit.perMilliliter) {
    actions.appendChild(button(t('Edit'), () => openBarcodeForm('remember', barcode, hit)));
  }
  if (hit.remembered) {
    actions.appendChild(button(t('Forget this barcode'), () => {
      if (!confirm(`${t('Forget this barcode?')}\n\n${t('Foods you\u2019ve already logged stay in your log.')}`)) return;
      rememberedBarcodes = LiftRemembered.forget(rememberedBarcodes, barcode.code);
      save(KEY.rememberedBarcodes, rememberedBarcodes);
      showBarcode(barcode);
    }));
  }
  if (actions.childNodes.length) box.appendChild(actions);
}

/* Food lookups go through a small Cloudflare Worker rather than straight to
 * Open Food Facts.
 *
 * Their two hosts each refuse one of the paths we need: search.openfoodfacts.org
 * sends no CORS headers so browsers block it, and world.openfoodfacts.org's
 * search endpoint returns 503 to datacentre traffic. The proxy calls them
 * server-side, where CORS doesn't apply, and adds the header on the way back.
 *
 * Source: worker.js in this repo.
 */
const PROXY = 'https://lift-proxy.dugcanlift.workers.dev';

/** A product as Open Food Facts gave it: the one row, as it always was. */
function offRow(h) {
  const row = el('div', 'entry');
  const info = el('div');
  info.appendChild(el('div', null, h.name));
  info.appendChild(el('div', 'muted',
    t('{kcal} kcal, {basis} - P {p} - F {f} - C {c}', { kcal: h.calories, basis: h.basis, p: h.proteinG, f: h.fatG, c: h.carbsG })));
  row.appendChild(info);
  row.onclick = () => { $('#food-search').classList.add('hidden'); openFoodForm(h); };
  return row;
}

/** The product's code as the barcode flow carries it. A code the database lists
 *  is without its leading zeros, and a UPC-A prints twelve digits. */
const barcodeOf = (code) => ({ code: String(code), printed: String(code).padStart(12, '0') });

/** What a name search has found so far, drawn once for every source:
 *  the foods the person remembered, then USDA's from this device, then Open Food
 *  Facts' as before. `found.usda` and `found.off` each say where they are. */
function drawSearch(found, offer) {
  const box = $('#fs-results');
  box.innerHTML = '';
  let rows = 0;
  const hits = (list) => list.forEach(({ hit, barcode }) => {
    rows += 1;
    box.appendChild(hitRow(hit, () => openBarcodeForm('log', barcode, hit)));
  });
  hits(found.mine);
  if (found.usda.state === 'done') hits(found.usda.items);
  if (found.off.state === 'done') {
    found.off.items.forEach((h) => { rows += 1; box.appendChild(offRow(h)); });
  }

  const say = (words) => box.appendChild(el('p', 'muted', words));
  if (found.usda.state === 'working') say(found.usda.note);
  if (found.usda.state === 'unavailable') say(unavailableText());
  if (found.off.state === 'searching') say(t('Searching...'));
  if (found.off.state === 'error') say(t('Could not reach Open Food Facts ({error}).', { error: found.off.error }));
  if (!rows && found.off.state !== 'searching' && found.usda.state !== 'working' && found.usda.state !== 'checking'
      && found.off.state !== 'error') {
    say(t('Nothing found for that.'));
  }
  if (found.usda.state === 'offer') {
    const b = el('button', 'ghost', t('Search USDA branded foods on this device ({size} MB, once)', { size: found.usda.size }));
    b.onclick = offer;
    box.appendChild(b);
  }
}

async function runSearch(query) {
  const barcode = LiftBarcode.typed(query);
  if (barcode) { await showBarcode(barcode); return; }

  const turn = ++searchTurn;
  // Three sources, each saying where it is. A name goes to the device's own
  // foods and the USDA database first and nowhere; Open Food Facts is asked as
  // it always was.
  const found = {
    mine: LiftNameSearch.remembered(rememberedBarcodes, query)
      .map((m) => ({ hit: rememberedHit(m), barcode: barcodeOf(m.code) })),
    usda: { state: 'checking' },
    off: { state: 'searching' },
  };
  const draw = () => { if (turn === searchTurn) drawSearch(found, () => searchUsda()); };

  // The USDA database is read only when it is already on this device. A name
  // search does not start a 21 MB download by itself: a barcode does, and here
  // the person is asked.
  const searchUsda = async () => {
    found.usda = { state: 'working', note: t('Searching...') };
    draw();
    try {
      const foods = await brandedFoodsReady((manifest) => {
        found.usda = { state: 'working', note: downloadingText(manifest) };
        draw();
      });
      const mine = new Set(found.mine.map((m) => m.barcode.code));
      const products = await foods.search(query);
      found.usda = {
        state: 'done',
        items: products.filter((p) => !mine.has(String(p.code)))
          .map((p) => ({ hit: usdaHit(p, foods), barcode: barcodeOf(p.code) })),
      };
    } catch (e) {
      console.warn('food database', e);
      found.usda = { state: 'unavailable' };
    }
    draw();
  };

  draw();
  (async () => {
    try {
      const manifest = await brandedFoodsManifest();
      const kept = brandedFoods || await LiftBrandedFoods.isKept({ manifest, caches: window.caches });
      if (turn !== searchTurn) return;
      if (kept) { await searchUsda(); return; }
      found.usda = { state: 'offer', size: Math.round(manifest.gz.bytes / 1e6) };
    } catch (e) {
      // No manifest, as on a first visit with no signal: nothing to offer.
      found.usda = { state: 'none' };
    }
    draw();
  })();

  try {
    const res = await fetch(`${PROXY}/search?q=${encodeURIComponent(query)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    found.off = { state: 'done', items: (data.hits || []).map(parseProduct).filter(Boolean) };
  } catch (e) {
    found.off = { state: 'error', error: e.message };
  }
  draw();
}

$('#fs-go').onclick = () => {
  const q = $('#fs-query').value.trim();
  if (q) runSearch(q);
};

$('#fs-query').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#fs-go').click(); }
});

function parseProduct(p) {
  const n = p.nutriments || {};
  const num = (v) => (typeof v === 'number' ? v : parseFloat(v));
  if (!p.product_name) return null;

  const read = (suffix) => {
    const cal = num(n[`energy-kcal_${suffix}`]);
    // No calorie figure makes an entry useless for tracking — better to skip
    // the product than log a misleading zero.
    if (isNaN(cal)) return null;
    return {
      calories: Math.round(cal),
      proteinG: Math.round(num(n[`proteins_${suffix}`]) || 0),
      fatG: Math.round(num(n[`fat_${suffix}`]) || 0),
      carbsG: Math.round(num(n[`carbohydrates_${suffix}`]) || 0),
      fiberG: Math.round(num(n[`fiber_${suffix}`]) || 0),
      // Unrounded, and null where the product does not say: rounding happens
      // once, on the amount eaten. See nutrients.js for sodium and salt.
      ...LiftNutrients.fromOpenFoodFacts(n, suffix),
    };
  };

  const perServing = read('serving');
  const per100 = read('100g');
  const values = perServing || per100;
  if (!values) return null;

  const brand = Array.isArray(p.brands) ? p.brands[0] : p.brands;
  const display = brand ? `${p.product_name} (${brand})` : p.product_name;
  const serving = (p.serving_size || '').trim();

  // Say which basis the numbers are on, so nobody logs a bowl of rice
  // thinking it was a portion when it was 100 grams.
  const basis = perServing ? (serving || t('per serving')) : t('per 100 g');

  return {
    name: `${display}, ${basis}`,
    basis,
    // Kept alongside whichever basis won above, because logging by weight
    // needs per-100 g specifically and this is the only place that knows
    // whether Open Food Facts gave us any. A product with only a serving
    // size cannot be weighed into, and the form says so rather than
    // guessing a conversion.
    per100: per100 || null,
    ...values,
  };
}

/* ---------------- road food ----------------
 *
 * Macro-friendly picks at fast-food chains and gas stations, ranked against
 * what is left of today. The ranking, the 10% "a little over" band, the
 * six-month staleness line and the entry shape are road-food.js, where node
 * tests them; this is the screen.
 *
 * road-food.json is fetched the first time Road Food opens, not at launch, and
 * the service worker keeps it from then on, so the list works on an interstate
 * with no signal. It is curated by hand from each chain's own published
 * nutrition (see the file's `source` and `checkedOn` per chain).
 *
 * No location, of any kind: you pick the chain. The recently used chains are
 * remembered on this device only, under KEY.roadRecent, and are deliberately
 * not in the backup -- a convenience about this screen, not a record. */

const ROAD_DB = 'road-food.json';
let roadData = null;
let roadLoading = null;
let roadError = null;
// { kind: 'picker' } | { kind: 'chain', id } | { kind: 'snacks', category }
/* What a coach marked in their own app and sent in the plan link: item ids,
 * and their name for the label. Stored whole, replaced whole by the next plan
 * that carries any (coach/PLAN-FORMAT.md "Road picks"). A plan with no picks
 * in it says nothing about them rather than retracting them, so clearing is
 * something this phone does, on this screen.
 *
 * An id this copy of road-food.json does not have is skipped everywhere,
 * silently: an item withdrawn since the plan was sent is not a broken row. */
let roadPicks = load(KEY.roadPicks, null);

const roadPickIds = () => (roadPicks && Array.isArray(roadPicks.ids) ? roadPicks.ids : []);
const roadPickWho = () => (roadPicks && typeof roadPicks.from === 'string' && roadPicks.from.trim()
  ? roadPicks.from.trim() : '');
/* "Doug's picks" when the coach named themselves, "Your coach's picks"
 * otherwise. One place, so the label and the heading cannot drift. */
const roadPicksLabel = (suffix) => (roadPickWho()
  ? t('{coach}’s {what}', { coach: roadPickWho(), what: suffix }) : t('Your coach’s {what}', { what: suffix }));

let roadView = { kind: 'picker' };
let roadMeal = 'LUNCH';
let roadNote = '';
/* Allergens avoided, shared by every place and kept on this device only
 * (road-food.js `allergens`). Read through its own try/catch, so a private
 * window or blocked storage is avoiding nothing, not a broken screen. */
const roadStorage = () => { try { return window.localStorage; } catch (e) { return null; } };
let roadAvoid = LiftRoadFood.allergens.load(roadStorage());
/* Items put together before ordering (road-food.js `meal`). Not kept: it is the
 * order in front of you, and a new place is a new order, so every way into a
 * place starts it empty. */
let roadPlate = LiftRoadFood.meal.empty();

function loadRoadFood() {
  if (roadData) return Promise.resolve(roadData);
  if (!roadLoading) {
    roadLoading = fetch(ROAD_DB)
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then((raw) => {
        if (!raw || !Array.isArray(raw.chains)) throw new Error('not a Road Food file');
        roadData = {
          chains: raw.chains.filter((c) => c && c.id && Array.isArray(c.items)),
          snacks: Array.isArray(raw.snacks) ? raw.snacks.filter(Boolean) : [],
          rules: Array.isArray(raw.rules) ? raw.rules : [],
        };
        roadError = null;
        return roadData;
      })
      .catch((e) => {
        // Cleared so opening Road Food again tries again, once there is signal.
        roadError = e;
        roadLoading = null;
        throw e;
      });
  }
  return roadLoading;
}

function openRoadFood() {
  roadView = { kind: 'picker' };
  roadMeal = guessMeal();
  roadNote = '';
  roadPlate = LiftRoadFood.meal.empty();
  showTab('road');
  loadRoadFood().then(render, render);
}

$('#road-open').onclick = openRoadFood;
$('#road-back').onclick = () => {
  if (roadView.kind === 'picker') { showTab('food'); return; }
  roadView = { kind: 'picker' };
  roadNote = '';
  roadPlate = LiftRoadFood.meal.empty();
  render();
  window.scrollTo(0, 0);
};

const roadDate = (key) => {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()), { year: 'numeric', month: 'short', day: 'numeric' });
};

// A document's own date, as precise as the document was: "Mar 29, 2021" for a
// chart that gives a day, "Nov 2022" for one that names only a month. Never
// more precise than that, so no day is invented for the reader.
const roadDocDate = (key) => {
  const p = String(key).split('-').map(Number);
  if (p.length > 2) return roadDate(key);
  return new Date(p[0], p[1] - 1, 1).toLocaleDateString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()), { year: 'numeric', month: 'short' });
};

const roadRecent = () => {
  const r = load(KEY.roadRecent, []);
  return Array.isArray(r) ? r : [];
};

function openRoadChain(id) {
  save(KEY.roadRecent, LiftRoadFood.remember(roadRecent(), id, 5));
  roadView = { kind: 'chain', id };
  roadNote = '';
  roadPlate = LiftRoadFood.meal.empty();
  render();
  window.scrollTo(0, 0);
}

function renderRoad() {
  const body = $('#road-body');
  body.innerHTML = '';
  $('#road-back').textContent = roadView.kind === 'picker' ? t('Back to Food') : t('All chains');

  if (!roadData) {
    const card = el('div', 'card');
    if (roadError) {
      card.appendChild(el('p', null, t('Road Food could not load its list.')));
      card.appendChild(el('p', 'muted', roadError.message === 'HTTP 404'
        ? t('The list is not on the site yet.')
        : t('It needs a connection the first time it opens, then it works offline. ')
          + `(${roadError.message})`));
      const retry = el('button', 'wide ghost', t('Try again'));
      retry.onclick = () => { roadError = null; render(); loadRoadFood().then(render, render); };
      card.appendChild(retry);
    } else {
      card.appendChild(el('p', 'muted', t('Loading the menus...')));
    }
    body.appendChild(card);
    return;
  }

  if (roadView.kind === 'chain') {
    const chain = roadData.chains.find((c) => c.id === roadView.id);
    if (chain) { renderRoadPlace(body, chain, false); return; }
    roadView = { kind: 'picker' };
  }
  if (roadView.kind === 'snacks') { renderRoadPlace(body, null, true); return; }
  renderRoadPicker(body);
}

function roadChainCard(chain) {
  const b = el('button', 'linkcard roadchain');
  b.appendChild(el('div', 'roadname', chain.name));
  const count = chain.items.length;
  const picked = LiftRoadFood.pickCount(chain.items, roadPickIds());
  b.appendChild(el('p', 'muted small',
    tn('{count} item', '{count} items', count)
    + (picked ? t(' · {n} picked for you', { n: picked }) : '')
    + (chain.publishedOn ? t(' · published {date}', { date: roadDocDate(chain.publishedOn) }) : '')
    + (chain.checkedOn ? t(' · checked {date}', { date: roadDate(chain.checkedOn) }) : '')));
  b.onclick = () => openRoadChain(chain.id);
  return b;
}

function renderRoadPicker(body) {
  body.appendChild(el('div', 'big', t('Road Food')));
  body.appendChild(el('p', 'muted', t('Pick where you are stopping. The list is ranked against what is '
    + 'left of today, and works with no signal once it has loaded.')));

  // What a coach marked, if a plan brought any. Only what this copy of the
  // file still has is counted -- an id it does not know is skipped, so the
  // card can be empty even when picks are stored, and then it is not drawn.
  const picks = roadPickIds();
  const everything = roadData.chains.reduce((all, c) => all.concat(c.items || []), [])
    .concat(roadData.snacks);
  const pickedTotal = LiftRoadFood.pickCount(everything, picks);
  if (pickedTotal) {
    const card = el('div', 'card');
    card.appendChild(el('div', 'roadfit', roadPicksLabel('picks')));
    const places = roadData.chains.filter((c) => LiftRoadFood.pickCount(c.items, picks)).length
      + (LiftRoadFood.pickCount(roadData.snacks, picks) ? 1 : 0);
    card.appendChild(el('p', 'muted',
      t('{items} at {places}, at the top of those lists. ', { items: tn('{count} item', '{count} items', pickedTotal), places: tn('{count} place', '{count} places', places) })
      
      + t('The ranking underneath them is unchanged.')));
    const clear = el('button', 'ghost wide', t('Clear these picks'));
    clear.onclick = () => {
      roadPicks = null;
      save(KEY.roadPicks, roadPicks);
      render();
    };
    card.appendChild(clear);
    body.appendChild(card);
  }

  const grid = el('div', 'roadgrid');
  if (roadData.snacks.length) {
    const gas = el('button', 'linkcard roadchain');
    gas.appendChild(el('div', 'roadname', t('Gas station')));
    const cats = [...new Set(roadData.snacks.map((s) => s.category).filter(Boolean))];
    const gasPicked = LiftRoadFood.pickCount(roadData.snacks, roadPickIds());
    gas.appendChild(el('p', 'muted small', (cats.length ? titleCase(cats.join(', ')) : t('Snacks'))
      + (gasPicked ? t(' · {n} picked for you', { n: gasPicked }) : '')));
    gas.onclick = () => {
      roadView = { kind: 'snacks', category: '' };
      roadNote = '';
      roadPlate = LiftRoadFood.meal.empty();
      render();
      window.scrollTo(0, 0);
    };
    grid.appendChild(gas);
  }
  body.appendChild(grid);

  const { recent, rest } = LiftRoadFood.orderChains(roadData.chains, roadRecent());
  if (recent.length) {
    body.appendChild(el('h2', null, t('Recent')));
    const g = el('div', 'roadgrid');
    recent.forEach((c) => g.appendChild(roadChainCard(c)));
    body.appendChild(g);
  }
  if (rest.length) {
    body.appendChild(el('h2', null, recent.length ? t('All chains') : t('Chains')));
    const g = el('div', 'roadgrid');
    rest.forEach((c) => g.appendChild(roadChainCard(c)));
    body.appendChild(g);
  }
  body.appendChild(el('p', 'muted small', t('Numbers come from each chain’s own published nutrition, checked by '
    + 'hand, and each place shows when the chain published them and when they were checked. '
    + 'LIFT never asks where you are.')));
}

/* The line at the top of a chain: what the list is ranked against, in words. */
function roadFitLine(card, remaining, ranked) {
  if (!remaining) {
    card.appendChild(el('div', 'roadfit', t('No goal set')));
    card.appendChild(el('p', 'muted', t('So this is ranked by protein per 100 kcal alone, with nothing '
      + 'left out. Set a goal on Home and it will rank against what is left of your day.')));
    return;
  }
  const kcal = Math.max(0, remaining.calories);
  const protein = remaining.proteinG > 0 ? t(' · {n} g protein', { n: remaining.proteinG }) : t(' · protein goal met');
  card.appendChild(el('div', 'roadfit', t('Fits your remaining {kcal} kcal', { kcal }) + protein));
  card.appendChild(el('p', 'muted', t('Most protein per 100 kcal first; lower sodium breaks a tie. '
    + 'Anything more than 10% over what is left is not shown.')));
  if (!ranked.fits.length && !ranked.over.length) {
    card.appendChild(el('p', null, remaining.calories <= 0
      ? t('Today’s calories are used, so nothing here fits what is left.')
      : t('Nothing here fits what is left today.')));
  }
}

/* One item as the entry "Log" writes: the same call for a single item and for
 * each item of a meal, so the day reads the same whichever way it was logged. */
const roadEntry = (item, placeName, loggedAt) => LiftRoadFood.entryFor(item, placeName, {
  id: uid(), date: todayKey(), loggedAt, meal: roadMeal,
});

/* " 380 kcal left today." after a log, or nothing with no goal. */
function roadLeftToday() {
  const left = remainingFor(todayKey());
  return left ? ' ' + (left.calories >= 0 ? t('{kcal} kcal left today.', { kcal: left.calories }) : t('{kcal} kcal over today.', { kcal: -left.calories })) : '';
}

/* Re-render, then put focus back on the row's button that was pressed: the
 * list was rebuilt under it. "−" on the last one falls back to that row's "+". */
function roadRefocus(item, less) {
  render();
  const find = (label) => [...document.querySelectorAll('#road-body .roadplus')]
    .find((b) => b.getAttribute('aria-label') === label);
  const target = (less && find(t('One less {name} in the meal', { name: item.name }))) || find(t('Add {name} to the meal', { name: item.name }));
  if (target) target.focus({ preventScroll: true });
}

function roadRow(item, placeName, isPick, allergens) {
  const row = el('div', 'entry roaditem');
  const info = el('div');
  info.appendChild(el('div', 'roadname', item.name));
  // Said in words, in the same muted type as the numbers: no colour, no
  // badge, and nothing at all on the items a coach did not pick.
  if (isPick) info.appendChild(el('div', 'roadpick', roadPicksLabel('pick')));
  const macro = (label, v) => (v == null ? null : `${label} ${Math.round(v)} g`);
  const parts = [
    item.kcal == null ? t('kcal not listed') : `${Math.round(item.kcal)} kcal`,
    item.proteinG == null ? t('protein not listed') : macro('P', item.proteinG),
    macro('C', item.carbsG), macro(t('F'), item.fatG), macro('Fib', item.fiberG),
  ].filter(Boolean);
  info.appendChild(el('div', 'muted', parts.join(' · ')));
  const density = LiftRoadFood.proteinPer100(item);
  const about = [];
  if (density != null && isFinite(density) && item.kcal > 0) about.push(t('{n} g protein per 100 kcal', { n: Math.round(density * 10) / 10 }));
  if (item.serving) about.push(item.serving);
  if (about.length) info.appendChild(el('div', 'muted small', about.join(' · ')));
  // Shown, never targeted: plain text, no colour, no threshold.
  const extras = LiftNutrients.entryLine(LiftRoadFood.entryFor(item));
  if (extras) info.appendChild(el('div', 'muted small', extras));
  if (item.modification) info.appendChild(el('div', 'muted small', item.modification));
  // What the chart says it contains, when it says. And while something is
  // avoided, what it does not say, in the body colour: an item is never
  // passed off as free of something its chart is silent on.
  const contains = LiftRoadFood.allergens.containsLine(item);
  if (contains) info.appendChild(el('div', 'muted small', contains));
  const unknown = LiftRoadFood.allergens.notStatedLine(
    LiftRoadFood.allergens.verdict(item, allergens.covered, roadAvoid));
  if (unknown) info.appendChild(el('div', 'small roadunstated', unknown));
  if (item.barcode) info.appendChild(el('div', 'muted small', t('Barcode {code}', { code: item.barcode })));
  row.appendChild(info);

  // "+" adds one to the meal being put together; once there is one, the count
  // and "−" show beside it. Only an item with calories and protein can go in.
  if (LiftRoadFood.meal.canAdd(item)) {
    const plate = el('span', 'roadplate');
    const count = LiftRoadFood.meal.count(roadPlate, item.id);
    if (count > 0) {
      const less = el('button', 'roadplus', '\u2212');
      less.type = 'button';
      less.setAttribute('aria-label', t('One less {name} in the meal', { name: item.name }));
      less.onclick = () => { roadPlate = LiftRoadFood.meal.remove(roadPlate, item); roadRefocus(item, true); };
      plate.appendChild(less);
      plate.appendChild(el('span', 'roadcount', String(count)));
    }
    const more = el('button', 'roadplus', '+');
    more.type = 'button';
    more.setAttribute('aria-label', t('Add {name} to the meal', { name: item.name }));
    more.onclick = () => { roadPlate = LiftRoadFood.meal.add(roadPlate, item); roadRefocus(item, false); };
    plate.appendChild(more);
    row.appendChild(plate);
  }

  const log = el('button', 'chip', t('Log'));
  log.setAttribute('aria-label', t('Log {name}', { name: item.name }));
  // Nothing to log without a calorie figure; every entry in LIFT has one.
  log.disabled = item.kcal == null;
  log.onclick = () => {
    food.push(roadEntry(item, placeName, Date.now()));
    save(KEY.food, food);
    roadNote = t('Logged {what} to {meal}.', { what: item.name, meal: MEAL_LABEL[roadMeal] }) + roadLeftToday();
    render();
  };
  row.appendChild(log);
  return row;
}

function renderRoadPlace(body, chain, isSnacks) {
  const items = isSnacks
    ? roadData.snacks.filter((s) => !roadView.category || s.category === roadView.category)
    : chain.items;

  body.appendChild(el('div', 'big roadname', isSnacks ? t('Gas station') : chain.name));

  // What the chain published, and when a person last read it: two different
  // facts, both on screen. A gas-station view mixes products, so it shows the
  // oldest date among what is on screen, and no snack states a date of its own.
  const dates = isSnacks ? items.map((s) => s.checkedOn).filter(Boolean).sort() : [chain.checkedOn].filter(Boolean);
  const checkedOn = dates[0];
  const publishedOn = isSnacks ? null : chain.publishedOn;
  const when = el('p', 'muted');
  when.textContent = publishedOn && checkedOn
    ? t('Published {published} · checked {checked}', { published: roadDocDate(publishedOn), checked: roadDate(checkedOn) })
    : publishedOn ? t('Published {date}', { date: roadDocDate(publishedOn) })
      : checkedOn ? t('Checked on {date}', { date: roadDate(checkedOn) })
        : t('No check date on file for these numbers.');
  const source = isSnacks ? null : chain.source;
  if (source && /^https:\/\//.test(source)) {
    when.appendChild(document.createTextNode(' · '));
    const a = el('a', null, t('source'));
    a.href = source;
    a.target = '_blank';
    a.rel = 'noopener';
    when.appendChild(a);
  }
  body.appendChild(when);
  // The warning keys off the chain's own document date when it states one, and
  // the day a person read it when it does not -- a 2021 chart read yesterday is
  // old, whoever read it and whenever.
  const aged = LiftRoadFood.ageDate({ publishedOn: publishedOn, checkedOn: checkedOn });
  if (aged && LiftRoadFood.isStale(aged, todayKey())) {
    body.appendChild(el('p', null, publishedOn
      ? t("These numbers are from the chain's chart dated {date}. Menus change, so check them against the board before you count on them.", { date: roadDocDate(publishedOn) })
        
      : t('These numbers are more than six months old. Menus change, so '
        + 'check them against the board before you count on them.')));
  }

  if (isSnacks) {
    const cats = [...new Set(roadData.snacks.map((s) => s.category).filter(Boolean))];
    const row = el('div', 'chips roadwrap');
    chips(row, [{ label: t('All'), c: '' }, ...cats.map((c) => ({ label: titleCase(c), c }))],
      (i) => i.c === (roadView.category || ''),
      (i) => { roadView = { kind: 'snacks', category: i.c }; render(); });
    body.appendChild(row);
  }

  // Allergens avoided: what contains one is hidden before anything is ranked,
  // and counted. A gas-station view mixes products and none states a chart.
  const allergens = { covered: isSnacks ? [] : (chain.allergensCovered || []) };
  const filtered = LiftRoadFood.allergens.filter(items, allergens.covered, roadAvoid);
  roadAvoidRow(body, filtered.hiddenCount, isSnacks ? null : chain);

  const remaining = remainingFor(todayKey());
  // Ranked first, then the coach's picks floated to the top of each group.
  // Nothing about the ranking changes: the same items fit, in the same order
  // among themselves, and the same ones are left out.
  const ranked = LiftRoadFood.withPicks(LiftRoadFood.rank(filtered.shown, remaining), roadPickIds());
  const fit = el('div', 'card');
  roadFitLine(fit, remaining, ranked);
  if (ranked.count) {
    fit.appendChild(el('p', 'muted', t('{picks} are first, marked. ', { picks: roadPicksLabel(t('picks')) })
      + t('Nothing else is moved, and nothing that fits is hidden.')));
  }
  body.appendChild(fit);

  if (roadNote) {
    const note = el('p', 'muted', roadNote);
    note.setAttribute('role', 'status');
    body.appendChild(note);
  }

  const cols = el('div', 'cols');
  const main = el('div', 'col');
  const side = el('div', 'col');
  cols.appendChild(main);
  cols.appendChild(side);
  body.appendChild(cols);

  main.appendChild(el('label', null, t('Log to')));
  const meals = el('div', 'chips roadwrap');
  chips(meals, MEALS.map((m) => ({ label: MEAL_LABEL[m], m })), (i) => i.m === roadMeal,
    (i) => { roadMeal = i.m; render(); });
  main.appendChild(meals);

  const placeName = isSnacks ? '' : chain.name;
  if (ranked.fits.length) {
    const list = el('div', 'card');
    ranked.fits.forEach((item) => list.appendChild(roadRow(item, placeName, ranked.picked[item.id], allergens)));
    main.appendChild(list);
  }
  if (ranked.over.length) {
    main.appendChild(el('h2', null, t('A little over')));
    main.appendChild(el('p', 'muted small', t('Within 10% of what is left.')));
    const list = el('div', 'card');
    // A pick that is over stays over: the pick is about the food, and what is
    // left of the day is the client's own arithmetic.
    ranked.over.forEach((item) => list.appendChild(roadRow(item, placeName, ranked.picked[item.id], allergens)));
    main.appendChild(list);
  }

  // The ordering rules: right after a menu changes, when the numbers are not.
  // Plain rules are about restaurants; a gas station gets only the ones
  // written for it.
  const rules = isSnacks
    ? LiftRoadFood.rulesFor(roadData.rules.filter((r) => r && Array.isArray(r.kinds)), 'snacks')
    : LiftRoadFood.rulesFor(roadData.rules, chain.kind);
  if (rules.length) {
    side.appendChild(el('h2', null, t('Ordering')));
    const card = el('div', 'card');
    const ul = el('ul', 'roadrules');
    rules.forEach((r) => ul.appendChild(el('li', null, r)));
    card.appendChild(ul);
    side.appendChild(card);
  }

  // The meal tray sits last and sticks to the bottom of the screen, so it is
  // seen wherever the row that was added had been scrolled to. Its menu is the
  // whole place, not the gas-station category on screen, so switching
  // category never drops an item from the total it is still counted in.
  const menu = isSnacks ? roadData.snacks : chain.items;
  if (!LiftRoadFood.meal.isEmpty(roadPlate)) roadTray(body, menu, placeName, remaining);
}

/* "Avoid": one chip per allergen, any number on, and while any is on, what was
 * hidden and whose chart said so. Nothing on this screen ever says "safe". */
function roadAvoidRow(body, hiddenCount, chain) {
  body.appendChild(el('label', null, t('Avoid')));
  const row = el('div', 'chips roadwrap');
  row.id = 'road-avoid';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('Avoid'));
  LiftRoadFood.allergens.all.forEach((a) => {
    const on = roadAvoid.indexOf(a) !== -1;
    const b = el('button', 'chip' + (on ? ' on' : ''), LiftRoadFood.allergens.label(a));
    b.type = 'button';
    b.dataset.allergen = a;
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => {
      roadAvoid = LiftRoadFood.allergens.save(on ? roadAvoid.filter((x) => x !== a) : roadAvoid.concat(a),
        roadStorage());
      render();
      // The row was rebuilt: keep focus on the chip that was pressed.
      const again = document.querySelector(`#road-avoid [data-allergen="${a}"]`);
      if (again) again.focus({ preventScroll: true });
    };
    row.appendChild(b);
  });
  body.appendChild(row);
  if (roadAvoid.length) {
    body.appendChild(el('p', 'muted small', LiftRoadFood.allergens.avoidNote(hiddenCount, chain)));
  }
}

/* The meal being put together: its line against what is left today, Clear,
 * and Log meal, which logs each item as its own entry exactly as Log does. */
function roadTray(body, menu, placeName, remaining) {
  const tray = el('div', 'card roadtray');
  tray.setAttribute('role', 'region');
  tray.setAttribute('aria-label', t('Your meal'));
  const words = el('div', 'roadtraytext');
  words.appendChild(el('div', 'muted small', t('Your meal')));
  const line = el('div', null, LiftRoadFood.meal.line(roadPlate, menu, remaining));
  line.setAttribute('aria-live', 'polite');
  words.appendChild(line);
  tray.appendChild(words);
  const clear = el('button', 'ghost', t('Clear'));
  clear.type = 'button';
  clear.onclick = () => { roadPlate = LiftRoadFood.meal.empty(); render(); };
  tray.appendChild(clear);
  const logMeal = el('button', null, t('Log meal'));
  logMeal.type = 'button';
  logMeal.onclick = () => {
    const chosen = LiftRoadFood.meal.items(roadPlate, menu);
    if (!chosen.length) return;
    const now = Date.now();
    chosen.forEach((item) => food.push(roadEntry(item, placeName, now)));
    save(KEY.food, food);
    roadNote = t('Logged {what} to {meal}.', { what: tn('{count} item', '{count} items', chosen.length), meal: MEAL_LABEL[roadMeal] })
      + roadLeftToday();
    roadPlate = LiftRoadFood.meal.empty();
    render();
  };
  tray.appendChild(logMeal);
  body.appendChild(tray);
}

/* ---------------- train ---------------- */

let trainDate = todayKey();
/* The week the "what you were asked to do" card is showing, and the day of it
 * it has open. Both null means "follow Train": the week containing the day on
 * screen, with that day open. The card's own arrows set the first, a row sets
 * the second, and the date nav clears both -- moving a day should not leave the
 * card describing a week the rest of the screen has left. */
let planWeekAnchor = null;
let planWeekOpen = null;

/* ---------------- exercise library ----------------
 *
 * 873 exercises from free-exercise-db, the same file and the same picker the
 * Coach app uses — a coach prescribing "Barbell Squat" and a client logging it
 * are then naming the same lift, which is what makes history match up.
 *
 * Fetched on first use. Someone who only tracks food never pays for it.
 */

let exerciseLibrary = null;
let libraryError = null;
let pickerSession = null;
let exerciseFilter = '';
/* My equipment (my-equipment.js): what is switched off on Home, read each
 * time the picker opens, and "Show all" for this one search, without changing
 * the setting -- iOS's picker holds both the same way. */
let equipmentNotOwned = new Set();
let showsAllEquipment = false;

const EQUIPMENT_FILTERS = ['barbell', 'dumbbell', 'machine', 'cable', 'body only', 'kettlebells'];

const titleCase = (text) => (text || '').replace(/\b[a-z]/g, (c) => c.toUpperCase());

async function loadExerciseLibrary() {
  if (exerciseLibrary || libraryError) return exerciseLibrary;
  try {
    const response = await fetch('exercises.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const raw = await response.json();
    exerciseLibrary = raw.exercises.map(([name, muscle, equipment, category, level]) => ({
      name,
      muscle: raw.muscles[muscle] || '',
      equipment: raw.equipment[equipment] || '',
      category: raw.categories[category] || '',
      level: raw.levels[level] || '',
    }));
  } catch (e) {
    libraryError = e.message;
  }
  return exerciseLibrary;
}

/* `onPick(name, equipment)`, when given, takes the pick instead of a
 * workout: the routine editor's Add exercise. */
let pickerOnPick = null;

async function openExercisePicker(session, onPick) {
  pickerSession = session;
  pickerOnPick = onPick || null;
  // The current gym's equipment (gyms.js).
  equipmentNotOwned = LiftGyms.now(localStorage, uid).notOwned;
  showsAllEquipment = false;
  const panel = $('#exercise-picker');
  panel.classList.remove('hidden');
  $('#ex-query').value = '';
  $('#ex-results').innerHTML = '';
  $('#ex-results').appendChild(el('p', 'muted', t('Loading the exercise library...')));
  panel.scrollIntoView({ block: 'nearest' });

  await loadExerciseLibrary();
  renderExercisePicker();
  $('#ex-query').focus();
}

function renderExercisePicker() {
  const results = $('#ex-results');
  results.innerHTML = '';

  const query = $('#ex-query').value.trim();

  // Typing a name nothing matches still has to work: the library is a
  // convenience, not a gate on what you are allowed to have done.
  const addByHand = (name, equipment) => {
    if (pickerOnPick) {
      $('#exercise-picker').classList.add('hidden');
      pickerOnPick(name, equipment);
      return;
    }
    pickerSession.exercises = pickerSession.exercises || [];
    pickerSession.exercises.push({
      id: uid(), name: name.trim(), equipment: (equipment || '').trim(), note: '', sets: [],
    });
    save(KEY.workouts, workouts);
    $('#exercise-picker').classList.add('hidden');
    render();
  };

  if (libraryError) {
    results.appendChild(el('p', 'muted',
      t('Could not load the exercise library ({error}).', { error: libraryError })));
    if (query) {
      const own = el('button', 'wide', t('Add "{name}" anyway', { name: query }));
      own.onclick = () => addByHand(query, '');
      results.appendChild(own);
    }
    return;
  }

  chips($('#ex-filters'),
    [{ label: t('All'), v: '' }, ...EQUIPMENT_FILTERS.map((e) => ({ label: titleCase(e), v: e }))],
    (i) => i.v === exerciseFilter,
    (i) => { exerciseFilter = i.v; renderExercisePicker(); });

  // Sort: Recent (your newest lifts first), Most done, A to Z
  // (exercise-sort.js), kept on this device. Applied before the first 40 are
  // taken, so a lift you do is never cut off below ones you never have.
  const sortMode = LiftExerciseSort.load(localStorage);
  const sortRow = $('#ex-sort');
  sortRow.innerHTML = '';
  sortRow.appendChild(el('span', 'muted small', t('Sort')));
  const sortChips = el('div', 'chips');
  sortChips.setAttribute('role', 'group');
  sortChips.setAttribute('aria-label', t('Sort'));
  chips(sortChips, LiftExerciseSort.SORTS.map((x) => ({ label: x.label, v: x.id })),
    (i) => i.v === sortMode,
    (i) => { LiftExerciseSort.save(i.v, localStorage); renderExercisePicker(); });
  sortRow.appendChild(sortChips);

  const needle = query.toLowerCase();
  const library = LiftExerciseSort.sort(exerciseLibrary || [], sortMode, LiftExerciseSort.history(workouts),
    (x) => x.name, (x) => x.equipment);
  const matches = library
    .filter((x) => !exerciseFilter || x.equipment === exerciseFilter)
    .filter((x) => !needle
      || x.name.toLowerCase().includes(needle)
      || x.muscle.toLowerCase().includes(needle));
  // Narrowed before the first 40 are taken, or the 40 could all be lifts it
  // then throws away -- iOS searches deeper when filtering for that reason.
  const filtering = equipmentNotOwned.size > 0 && !showsAllEquipment;
  const narrowed = LiftEquipment.filter(matches, filtering ? equipmentNotOwned : new Set(), (x) => x.equipment);
  const hits = narrowed.shown.slice(0, 40);

  if (!hits.length && narrowed.leftOut > 0) {
    results.appendChild(el('strong', null, t('Nothing with your equipment')));
    results.appendChild(el('p', 'muted', LiftEquipment.leftOutText(narrowed.leftOut)));
    const all = el('button', 'ghost wide', t('Show all'));
    all.onclick = () => { showsAllEquipment = true; renderExercisePicker(); };
    results.appendChild(all);
  } else if (!hits.length) {
    results.appendChild(el('p', 'muted', t('Nothing matches that.')));
  } else if (equipmentNotOwned.size) {
    // Says the list is narrowed, and by how much, with the way out.
    const row = el('div', 'entry equipmentrow');
    row.appendChild(el('div', 'muted small', LiftEquipment.rowText(filtering, narrowed.leftOut)));
    const flip = el('button', 'ghost', filtering ? t('Show all') : t('Only mine'));
    flip.onclick = () => { showsAllEquipment = !showsAllEquipment; renderExercisePicker(); };
    row.appendChild(flip);
    results.appendChild(row);
  }

  hits.forEach((hit) => {
    const row = el('button', 'chip wide',
      `${hit.name} - ${hit.muscle}${hit.equipment ? `, ${hit.equipment}` : ''}`);
    row.onclick = () => addByHand(hit.name, titleCase(hit.equipment));
    results.appendChild(row);
  });

  if (query) {
    const own = el('button', 'ghost wide', t('Add "{name}" as typed', { name: query }));
    own.onclick = () => addByHand(query, '');
    results.appendChild(own);
  }
}

$('#ex-cancel').onclick = () => $('#exercise-picker').classList.add('hidden');
$('#ex-query').addEventListener('input', () => {
  if (pickerSession) renderExercisePicker();
});

/** What a prescribed set asks for: "225 x 5 @8", "5 reps", "1600 m 10:00".
 *
 * The body comes from plan-log.js, which prints the asked and the logged rows
 * of the week card with it: a set has to read the same way here and there, or
 * the card would be comparing two different sentences. The side is added here
 * because this list is flat -- the card groups its sets by side and would say
 * it twice. */
function formatPrescription(set, kind) {
  const side = LiftSides.label(set);
  return LiftPlanLog.setText(set) + (side ? ` ${side}` : '') + kindSuffix(kind);
}

/* " drop", " rest-pause", or nothing: a set's kind, said after its side --
 * "30 x 12 L drop", Coach web's order. The caller passes the kind as
 * LiftSetTypes.kindAt resolves it, so an exercise's first set is straight
 * whatever it says. */
const kindSuffix = (kind) => {
  const label = LiftSetTypes.kindLabel(kind);
  return label ? ` ${label}` : '';
};

/* An exercise's heading, with its place in a superset or circuit when it has
 * one: "A1 · Dumbbell Bench Press (Dumbbell)". The group itself is named once,
 * above its first member, by groupHeading. */
function exerciseHeading(ex, label) {
  const title = ex.equipment ? `${ex.name} (${ex.equipment})` : ex.name;
  return el('h3', null, label ? `${label.member} \u00b7 ${title}` : title);
}

function groupHeading(parent, label) {
  if (label && label.first) parent.appendChild(el('p', 'group-label', label.group));
}

/* The coach's session for this day, shown above your own log rather than
 * inside it. Starting it copies the prescription into a real workout you can
 * then correct — see startPrescribed. */
function renderPrescribed() {
  const wrap = $('#prescribed');
  wrap.innerHTML = '';

  renderTemplates(wrap);

  prescribedFor(trainDate).forEach((prescription) => {
    const card = el('div', 'card');
    const from = typeof prescription.fromCoach === 'string'
      ? t('From {coach}', { coach: prescription.fromCoach }) : t('From your coach');
    card.appendChild(el('p', 'muted', from));
    card.appendChild(el('p', 'big', prescription.name));

    // A superset or circuit is named once, above its first member, and each
    // member carries its place in it: "Superset A", then "A1 · …", "A2 · …".
    const labels = LiftSetTypes.groupLabels(prescription.exercises);
    prescription.exercises.forEach((exercise, index) => {
      const block = el('div', 'exercise');
      groupHeading(block, labels[index]);
      block.appendChild(exerciseHeading(exercise, labels[index]));
      // Each side: the sets are listed once and done on both, so say so and
      // say what that comes to -- "Each side · L 4 · R 3" for the seven-set
      // case, where the extra left set is listed with its L.
      if (exercise.eachSide) {
        const targets = LiftSides.prescribedTargets(exercise.sets, true);
        block.appendChild(el('p', 'muted', t('Each side \u00b7 L {left} \u00b7 R {right}', { left: targets.left, right: targets.right })));
      }
      exercise.sets.forEach((set, i) => {
        block.appendChild(el('div', 'muted',
          `${i + 1}.  ${formatPrescription(set, LiftSetTypes.kindAt(exercise.sets, i))}`));
      });
      if (exercise.note) block.appendChild(el('p', 'muted', exercise.note));
      card.appendChild(block);
    });

    const started = prescription.startedSessionId
      && workouts.some((w) => w.id === prescription.startedSessionId);

    if (started) {
      card.appendChild(el('p', 'muted', t('Started - log what you actually did below.')));
    } else {
      const go = el('button', 'wide', t('Start this session'));
      go.onclick = () => startPrescribed(prescription);
      card.appendChild(go);
    }

    wrap.appendChild(card);
  });
}

/* ---------------- what you were asked to do, and what you did ----------------
 *
 * A coach's plan and your log have lived side by side on this device and been
 * shown side by side nowhere: Train is one day at a time, so a booked
 * Wednesday is invisible on Thursday, and Next is disabled past today, so a
 * Friday that has not happened cannot be looked at at all. The card is a week
 * for that reason, and the rules are in plan-log.js where node can test the
 * sentences it produces rather than an eye on a screen.
 *
 * You are not being graded here. No score, no percentage, no streak, no colour
 * on a day nothing was logged against, and nothing carried from one week to the
 * next -- `LiftPlanLog.lines` is walked by the line-discipline tests so that
 * stays true as the card grows.
 */
function resetPlanWeek() { planWeekAnchor = null; planWeekOpen = null; }

/** One row of sets: "Asked   L 40 x 8 · 40 x 8   R 40 x 8" .
 *
 * Both the groups and the suffix, always. "each side" is a clause on the ask
 * rather than a set of its own, and a row that drew the groups and dropped it
 * would print a plan asking for half of what it asks for. */
/* One block of the card, drawn as it always was and **said as one sentence**.
 *
 * `plan-log.js` composes the sentence; this only decides how a browser is
 * told to use it. There is no attribute that means "read these five lines as
 * one thing": `aria-label` on a plain `div` is not exposed, and `role="text"`
 * is one engine's extension. What is universal is hiding the drawn lines from
 * the accessibility tree and putting the sentence beside them in an element
 * that takes no space -- so the card looks byte for byte the same and reads
 * as English.
 */
function saidAs(parent, sentence, draw) {
  if (sentence) parent.appendChild(el('span', 'sronly', sentence));
  const shown = el('div', 'saidabove');
  if (sentence) shown.setAttribute('aria-hidden', 'true');
  draw(shown);
  parent.appendChild(shown);
}

function saidLine(parent, cls, text, sentence) {
  saidAs(parent, sentence, (into) => into.appendChild(el('p', cls, text)));
}

function planSetRow(row) {
  const line = el('div', 'planset');
  line.appendChild(el('span', 'planset-label', row.label));
  const body = el('span');
  row.groups.forEach((group) => {
    const chunk = el('span', 'planset-group');
    if (group.label) chunk.appendChild(el('b', null, `${group.label} `));
    chunk.appendChild(document.createTextNode(group.text));
    body.appendChild(chunk);
  });
  if (row.suffix) body.appendChild(document.createTextNode(row.suffix));
  line.appendChild(body);
  return line;
}

/** One day of the week, opened out: the lifts, what each asked for and what
 *  came back, and anything logged that nothing asked for. */
function planDayDetail(day) {
  const detail = el('div', 'planday');
  day.exercises.forEach((ex) => {
    const block = el('div', 'exercise');
    // The heading stays a heading -- it is how a screen reader jumps between
    // lifts -- and everything under it is one announcement, so the asked row
    // and the logged row arrive as the comparison they are rather than as two
    // lists of numbers two swipes apart.
    const heading = el('h3', null, ex.title);
    heading.setAttribute('aria-label', LiftPlanLog.plainly(ex.title));
    block.appendChild(heading);
    saidAs(block, ex.spokenDetail, (into) => {
      if (ex.sideLine) into.appendChild(el('p', 'muted', ex.sideLine));
      if (ex.countLine) into.appendChild(el('p', 'muted', ex.countLine));
      if (ex.asked) into.appendChild(planSetRow(ex.asked));
      if (ex.logged) into.appendChild(planSetRow(ex.logged));
      // Under the pair, where it says what the two rows above it are.
      if (ex.substitution) into.appendChild(el('p', 'muted', ex.substitution));
    });
    detail.appendChild(block);
  });
  if (day.alsoLogged.length) {
    const block = el('div', 'exercise');
    block.appendChild(el('h3', null, t('Also logged')));
    day.alsoLogged.forEach((ex) => saidLine(block, 'muted', ex.text, ex.spoken));
    detail.appendChild(block);
  }
  // What a coach booked for this day to eat, under the training it sits beside.
  // Stated and nothing more -- no verdict per slot, no macros, and nothing at
  // all about what was logged. plan-log.js says at length why.
  if (day.meals.length) {
    const block = el('div', 'exercise');
    block.appendChild(el('h3', null, t('Meals')));
    day.meals.forEach((meal) => {
      const row = el('div', 'bookedmeal');
      // Two columns on screen, one sentence aloud: a slot read on its own is
      // a word with no dish after it.
      saidAs(row, meal.spokenTitle, (into) => {
        into.appendChild(el('span', 'planset-label', meal.slotLabel));
        into.appendChild(el('span', null, meal.detail));
      });
      block.appendChild(row);
    });
    detail.appendChild(block);
  }
  return detail.childNodes.length ? detail : null;
}

function renderPlanWeek() {
  const wrap = $('#plan-week');
  wrap.innerHTML = '';

  const week = LiftPlanLog.compare({
    training, workouts, plan, today: todayKey(), anchor: planWeekAnchor || trainDate,
  });
  // Nothing at all rather than an empty frame. Someone who has never been sent
  // a plan should not meet this card by being told it has nothing for them,
  // and a week of your own training held up against a plan nobody wrote would
  // be the app inventing an expectation.
  if (!week) return;

  const card = el('div', 'card');
  card.appendChild(el('p', 'muted', LiftPlanLog.sentBy(week, training, plan)));

  const nav = el('div', 'weeknav');
  // The arrows move between weeks a coach actually booked, not one week at a
  // time: a card that vanished on the way to an empty week would take its own
  // arrows with it and leave no way back.
  // An arrow's accessible name is its glyph unless it is given one, and `‹`
  // is a quotation mark. Disabled is native, and said in the same breath so a
  // reader is told the week has nowhere to go rather than only shown it.
  const step = (label, name, direction) => {
    const target = LiftPlanLog.adjacentWeek(training, week.from, direction, plan);
    const b = el('button', null, label);
    b.disabled = !target;
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-disabled', String(!target));
    b.onclick = () => { planWeekAnchor = target; planWeekOpen = null; render(); };
    return b;
  };
  nav.appendChild(step('\u2039', t('Previous booked week'), -1));
  const head = el('div', null, week.head);
  head.setAttribute('aria-label', week.spokenHead);
  nav.appendChild(head);
  nav.appendChild(step('\u203a', t('Next booked week'), 1));
  card.appendChild(nav);

  // Exactly one day is open, and by default it is the day the rest of Train is
  // showing -- so the card follows the screen rather than keeping a second idea
  // of where you are.
  const open = planWeekOpen
    || (week.days.some((d) => d.key === trainDate) ? trainDate : null);

  week.days.forEach((day, index) => {
    const row = el('button', 'linkrow');
    // One name for the row, not four fragments -- and the two things pressing
    // it does. `aria-expanded` says which state it is in, which the card drew
    // only by whether more lines followed; the hint says that opening a day
    // Train can show also moves Train there, which nothing on screen said.
    const detailId = `plan-week-day-${index}`;
    row.setAttribute('aria-label', day.openable
      ? t('{day}. Opens this day on Train', { day: day.spoken })
      : day.spoken);
    row.setAttribute('aria-expanded', String(day.key === open));
    row.setAttribute('aria-controls', detailId);
    const shown = el('div', null, day.text);
    shown.setAttribute('aria-hidden', 'true');
    row.appendChild(shown);
    row.onclick = () => {
      planWeekOpen = day.key;
      // A day Train can show moves Train to it. A day that has not happened
      // cannot be shown there, which is exactly why its prescription is
      // printed here instead.
      if (day.openable) { trainDate = day.key; planWeekAnchor = null; }
      render();
    };
    card.appendChild(row);

    if (day.key !== open) return;
    const detail = planDayDetail(day);
    if (detail) {
      detail.id = detailId;
      card.appendChild(detail);
    }
  });

  card.appendChild(el('p', 'muted small', week.footer));
  wrap.appendChild(card);
}

/* Templates a coach sent without a date on them. Shown on whatever day you are
 * looking at, because that is the point of them — you decide when. */
function renderTemplates(wrap) {
  if (!templates.length) return;

  const card = el('div', 'card');
  card.appendChild(el('p', 'muted', t('From your coach, to do when you like')));

  templates.forEach((template) => {
    const row = el('div', 'entry');
    const info = el('div');
    info.appendChild(el('div', null, template.name));
    const sets = template.exercises.reduce((t, e) => t + e.sets.length, 0);
    info.appendChild(el('div', 'muted',
      t('{exercises} exercises - {sets} sets', { exercises: template.exercises.length, sets })));
    row.appendChild(info);

    const go = el('button', 'ghost', t('Start'));
    go.onclick = () => startPrescribed({ ...template, date: trainDate });
    row.appendChild(go);

    const drop = el('button', 'x', '\u00d7');
    drop.onclick = () => {
      if (!confirm(t('Remove "{name}" from your templates?', { name: template.name }))) return;
      templates = templates.filter((t) => t.id !== template.id);
      save(KEY.templates, templates);
      render();
    };
    row.appendChild(drop);

    card.appendChild(row);
  });

  wrap.appendChild(card);
}

function renderTrain() {
  $('#train-date').textContent = dateLabel(trainDate);
  $('#train-next').disabled = trainDate === todayKey();

  chips($('#focus-chips'), Object.keys(FOCUS).map((k) => ({ label: FOCUS[k].label, k })),
    (i) => i.k === settings.focus,
    (i) => { settings.focus = i.k; save(KEY.settings, settings); render(); });

  renderGymMenu();
  renderLighterWeek();
  renderPrescribed();
  renderUpNext();
  renderPlanWeek();
  renderRoutines();
  renderOutdoor();
  renderMusclesWeek();
  renderYear();

  const f = currentFocus();
  const out = $('#session-list');
  out.innerHTML = '';
  forgetMissingLiveSession();
  // The current gym (gyms.js), read once a render: its pound rack for
  // "Per side: 45 · 25" under a bar set, and its dumbbells for warm-ups.
  const gym = LiftGyms.now(localStorage, uid);
  const rack = gym.plates;

  sessionsFor(trainDate).forEach((session) => {
    const card = el('div', 'card');
    const live = isLive(session);
    if (live) card.classList.add('live');

    const nameInput = el('input');
    nameInput.type = 'text';
    nameInput.placeholder = t('Workout name');
    nameInput.value = session.name || '';
    nameInput.onchange = () => { session.name = nameInput.value; save(KEY.workouts, workouts); };
    card.appendChild(nameInput);

    if (sessionSets(session)) {
      card.appendChild(el('p', 'muted', focusSummary(session, f)));
    }

    // Labelled as the coach's card or the routine labels them: a group from
    // a plan or a routine is copied onto the day when it starts.
    const labels = LiftSetTypes.groupLabels(session.exercises || []);
    (session.exercises || []).forEach((ex, index) => {
      const block = el('div', 'exercise');
      groupHeading(block, labels[index]);
      block.appendChild(exerciseHeading(ex, labels[index]));

      // Left and right, when this exercise is logged that way. "L 3 · R 2"
      // under the name is the whole point of the counts: a side you skipped
      // is invisible in a list of sets and obvious here.
      const perSide = perSideOn(ex);
      const pending = pendingNamedSide(ex);
      const sided = perSide || pending;
      // Against the coach's prescription when there is one with sides in it,
      // "L 1/3 · R 0/3", and "L 4/3" when over; otherwise the plain count.
      const counts = LiftSides.targetsLabel(ex.prescribed, ex.eachSide, ex.sets || [])
        || (sided ? LiftSides.countsLabel(ex.sets || []) : '');
      if (counts) block.appendChild(el('p', 'muted', counts));

      const prev = lastPerformed(ex, session);
      if (prev) block.appendChild(el('p', 'muted', t('Last time: {sets}', { sets: prev.sets.map(formatSet).join('   ') })));

      (ex.sets || []).forEach((st, i) => {
        const row = el('div', 'entry' + (st.warmup ? ' warmup' : ''));
        // "drop" or "rest-pause" when the plan or routine asked for one.
        const text = el('div', null,
          `${i + 1}.  ${formatSet(st)}${kindSuffix(LiftSetTypes.kindAt(ex.sets, i))}`);
        // A warm-up reads in the secondary color with "warmup" beside it, as
        // on LIFT iPhone, and is left out of the next weight, lighter weeks,
        // records, the estimated max and the counts on Home.
        if (st.warmup) text.appendChild(el('span', 'warmupword', ' ' + t('warmup')));
        // What to load, for a lift on a bar: plates.js, LIFT iOS's PlateLine.
        const plates = f.weight ? LiftPlates.setLine(ex.name, ex.equipment, st.weightLb, rack) : null;
        if (plates) {
          const line = el('div', 'plateline', plates);
          line.setAttribute('aria-label', plates.split(' \u00b7 ').join(', '));
          text.appendChild(line);
        }
        row.appendChild(text);
        // "Warmup" makes a working set a warm-up; "Working" undoes it.
        const flag = el('button', 'ghost setflag', st.warmup ? t('Working') : t('Warmup'));
        flag.type = 'button';
        flag.setAttribute('aria-label', st.warmup
          ? t('Set {n}: make it a working set', { n: i + 1 }) : t('Set {n}: make it a warmup', { n: i + 1 }));
        flag.onclick = () => {
          if (st.warmup) delete st.warmup; else st.warmup = true;
          save(KEY.workouts, workouts);
          render();
        };
        row.appendChild(flag);
        if (live) row.appendChild(doneTick(session, ex, st, i));
        const x = el('button', 'x', '\u00d7');
        x.onclick = () => {
          ex.sets = ex.sets.filter((s) => s.id !== st.id);
          save(KEY.workouts, workouts);
          untick(st.id);
          render();
        };
        row.appendChild(x);
        block.appendChild(row);
      });

      const hint = progressionHint(session, ex, sided);
      if (hint) block.appendChild(hint);
      const warm = f.weight ? warmupHint(ex, gym, sided) : null;
      if (warm) block.appendChild(warm);

      /* One tap more than a normal set, not two: the side is already picked
       * -- whichever has fewer sets so far -- and Add set logs it there. */
      if (sided) {
        const picker = el('div', 'chips');
        const options = [{ label: t('L'), v: LiftSides.LEFT }, { label: t('R'), v: LiftSides.RIGHT }];
        if (!perSide) options.unshift({ label: t('Both'), v: 'both' });
        chips(picker, options,
          (i) => i.v === chosenSide(ex),
          (i) => { sideChoice[ex.id] = i.v; render(); });
        block.appendChild(picker);
      }

      const actions = el('div', 'exercise-actions');
      const add = el('button', 'ghost', t('Add set'));
      add.onclick = () => addSetPrompt(ex, f, sided ? LiftSides.of(chosenSide(ex)) : null);
      actions.appendChild(add);

      /* The choice itself, offered on every exercise because the bundled list
       * cannot say which lifts have a side and a name only guesses. Off, this
       * is the only thing on the screen that was not here before.
       *
       * "Per side" rather than "L / R": beside the L and R chips it would
       * read as a third side to log on, which is the one thing it is not. */
      // The preference itself, not whether L / R happens to be showing: a
      // named set from the coach shows them without switching this on.
      const toggle = el('button', 'chip' + (perSide ? ' on' : ''), t('Per side'));
      toggle.title = perSide ? t('Log both sides as one set') : t('Log left and right separately');
      toggle.setAttribute('aria-pressed', perSide ? 'true' : 'false');
      toggle.onclick = () => {
        setPerSide(ex, !perSide);
        delete sideChoice[ex.id];
        render();
      };
      actions.appendChild(toggle);
      block.appendChild(actions);

      card.appendChild(block);
    });

    const addEx = el('button', 'ghost wide', t('Add exercise'));
    addEx.onclick = () => openExercisePicker(session);
    card.appendChild(addEx);

    const control = liveSessionControl(session, live);
    if (control) card.appendChild(control);

    if ((session.exercises || []).length) {
      const keep = el('button', 'ghost wide', t('Save as routine'));
      keep.onclick = () => saveAsRoutine(session);
      card.appendChild(keep);
    }

    const del = el('button', 'ghost wide', t('Delete workout'));
    del.onclick = () => {
      if (!confirm(t('Delete this workout?'))) return;
      workouts = workouts.filter((w) => w.id !== session.id);
      save(KEY.workouts, workouts);
      if (isLive(session)) endLiveSession();
      render();
    };
    card.appendChild(del);

    out.appendChild(card);
  });

  // New bests on this day, under its exercises: worked out now and never
  // stored, so editing a set or an earlier day changes it (personal-bests.js).
  // One card for the day, under its last workout. No badge, no count.
  const bests = LiftPersonalBests.results(LiftPersonalBests.liftsOn(trainDate, workouts), 'lb');
  if (bests.length) {
    const card = el('div', 'card bests');
    card.appendChild(el('strong', null, LiftPersonalBests.TITLE));
    bests.forEach((b) => {
      const lift = el('div', 'best');
      lift.appendChild(el('div', null, b.title));
      b.lines.forEach((line) => lift.appendChild(el('div', 'muted', line)));
      card.appendChild(lift);
    });
    out.appendChild(card);
  }
}

/* "Gym: Home", at the top of the day, only when there are two or more gyms:
 * someone with one gym sees nothing new (gyms.js). Changing it changes plate
 * math, search's equipment, the next weight's dumbbells and the warm-ups. */
function renderGymMenu() {
  const wrap = $('#gym-menu');
  wrap.innerHTML = '';
  const state = LiftGyms.load(localStorage, uid);
  if (state.gyms.length < 2) return;
  const label = el('label', 'gymmenu');
  label.appendChild(el('span', null, t('Gym: ')));
  const pick = el('select');
  state.gyms.forEach((g) => {
    const option = el('option', null, g.name);
    option.value = g.id;
    if (g.id === state.current) option.selected = true;
    pick.appendChild(option);
  });
  pick.onchange = () => { LiftGyms.choose(localStorage, pick.value); render(); };
  label.appendChild(pick);
  wrap.appendChild(label);
}

/* A lighter week (deload.js): offered at the top of Train when two or more of
 * your lifts have stopped going up, with the reason said; while one runs,
 * when it ends. Today only, like Up next. A coach's sessions are not read. */
function renderLighterWeek() {
  const wrap = $('#lighter-week');
  wrap.innerHTML = '';
  const today = todayKey();
  if (trainDate !== today) return;
  const weeks = LiftDeload.readWeeks(localStorage);
  const now = LiftDeload.active(weeks, today);
  if (now) {
    const card = el('div', 'card lighter');
    card.appendChild(el('strong', null, LiftDeload.untilText(now)));
    const end = el('button', 'ghost', t('End it now'));
    end.onclick = () => { LiftDeload.endNow(localStorage, today); render(); };
    card.appendChild(end);
    wrap.appendChild(card);
    return;
  }
  if (!LiftDeload.enabled(localStorage)) return;
  const lifts = LiftDeload.lifts(ownSessions(), today, (key) => LiftDeload.inside(weeks, key));
  const offer = LiftDeload.suggestion(lifts, today, LiftDeload.lastEnd(weeks), LiftDeload.snoozedUntil(localStorage));
  if (!offer) return;
  const card = el('div', 'card lighter');
  card.appendChild(el('strong', null, LiftDeload.TITLE));
  offer.lines.forEach((line) => card.appendChild(el('p', null, line)));
  const row = el('div', 'row');
  const go = el('button', null, t('Start a lighter week'));
  go.onclick = () => { LiftDeload.start(localStorage, today); render(); };
  const later = el('button', 'ghost', t('Not now'));
  later.onclick = () => { LiftDeload.snooze(localStorage, today); render(); };
  row.appendChild(go);
  row.appendChild(later);
  card.appendChild(row);
  wrap.appendChild(card);
}

/* ---------------- live session ----------------
 *
 * The "training now" mode of a workout, from LIFT iOS: a done tick on each
 * set, the rest a tick starts, a countdown at the foot of Train, and the
 * screen kept on. The rules and their tests are live-session.js; this is the
 * screen. The ticks are kept beside the log under lift.liveSession, never on a
 * set, so a backup, the CSV and Send to Coach are what they were. */
let liveSession = LiftLiveSession.readLive(localStorage);
const restTimer = new LiftLiveSession.RestTimer(localStorage);
restTimer.restore(Date.now());

const isLive = (session) => !!liveSession && liveSession.sessionId === session.id;
/* RPE or RIR, as Home -> Training settings has it (effort.js). */
const effortScale = () => LiftEffort.scale(localStorage);

/* A live workout deleted, or replaced by a restore, takes its session along. */
function forgetMissingLiveSession() {
  if (liveSession && !workouts.some((w) => w.id === liveSession.sessionId)) endLiveSession();
}

function startLiveSession(session) {
  if (liveSession) restTimer.sessionEnded();
  liveSession = LiftLiveSession.start(session.id, Date.now());
  LiftLiveSession.writeLive(liveSession, localStorage);
  syncScreenHold();
}

function endLiveSession() {
  liveSession = null;
  LiftLiveSession.writeLive(null, localStorage);
  restTimer.sessionEnded();
  syncScreenHold();
  renderRestBanner();
}

/* A set gone from the log is a set no longer ticked, and its rest goes too. */
function untick(setId) {
  restTimer.setUndone(setId);
  if (liveSession && LiftLiveSession.isDone(liveSession, setId)) {
    liveSession = LiftLiveSession.withTick(liveSession, setId, false);
    LiftLiveSession.writeLive(liveSession, localStorage);
  }
}

/* Done, during a live session. Ticking starts the rest the day decides
 * (LiftLiveSession.after: a superset round, a drop set or rest-pause next);
 * unticking takes back the rest this set started, and only that one. */
function doneTick(session, ex, st, index) {
  const done = LiftLiveSession.isDone(liveSession, st.id);
  const b = el('button', 'tick' + (done ? ' on' : ''));
  b.type = 'button';
  b.setAttribute('aria-label', t('Set {n} done', { n: index + 1 }));
  b.setAttribute('aria-pressed', String(done));
  if (!done) b.title = t('Starts your rest');
  b.onclick = () => {
    if (!liveSession) return;
    liveSession = LiftLiveSession.withTick(liveSession, st.id, !done);
    LiftLiveSession.writeLive(liveSession, localStorage);
    if (!done) {
      const decision = LiftLiveSession.after(st.id,
        LiftLiveSession.exercisesOf(session, liveSession.done), LiftLiveSession.restSeconds(localStorage));
      restTimer.apply(st.id, decision, LiftLiveSession.restName(ex), Date.now());
    } else {
      restTimer.setUndone(st.id);
    }
    render();
    const again = document.querySelector(`#session-list .tick[data-set="${st.id}"]`);
    if (again) again.focus({ preventScroll: true });
  };
  b.dataset.set = st.id;
  return b;
}

/* Optional, as on iOS: a day log is complete without ever starting this. It
 * is offered on a workout today; once live, the workout says so, with End. */
function liveSessionControl(session, live) {
  if (live) {
    const row = el('div', 'liverow');
    row.appendChild(el('span', 'livelabel', t('Live session')));
    const end = el('button', 'ghost', t('End'));
    end.type = 'button';
    end.onclick = () => { endLiveSession(); render(); };
    row.appendChild(end);
    return row;
  }
  if (session.date !== todayKey()) return null;
  const start = el('button', 'ghost wide', t('Start live session'));
  start.onclick = () => { startLiveSession(session); render(); };
  return start;
}

/* The rest at the foot of Train while one is running: the time left, fifteen
 * seconds either way, and Skip. Once it is over it says so, plainly, and the
 * phone vibrates where the browser can -- there is no notification, on
 * purpose. A tick that starts no rest shows what comes next here instead
 * ("Next: Seated Cable Rows", "Drop set next"), until the next tick or Done.
 *
 * Every figure is worked out from the rest's end time and the clock, so a tab
 * brought back from the background reads right on its first frame. The
 * one-second interval only redraws; it keeps no count of its own. */
let restInterval = null;
let restBannerKey = '';
// A rest already over when the page loads was over before anyone was here.
let vibratedFor = restTimer.current && LiftLiveSession.isOver(restTimer.current, Date.now())
  ? restTimer.current.endsAt : null;

function restButton(text, label, onClick) {
  const b = el('button', 'restbtn', text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
}

function renderRestBanner() {
  const banner = $('#rest-banner');
  const now = Date.now();
  restTimer.restore(now);
  const rest = restTimer.current;
  const cue = restTimer.cue;
  const showing = currentTab === 'train' && (rest || cue);
  if (!(rest || cue)) {
    clearInterval(restInterval);
    restInterval = null;
  } else if (rest && !restInterval) {
    restInterval = setInterval(renderRestBanner, 1000);
  }
  // The phone vibrates on whichever screen is up, once, as iOS taps it; the
  // words wait on Train, where iOS's banner is.
  const over = rest ? LiftLiveSession.isOver(rest, now) : false;
  if (over && vibratedFor !== rest.endsAt) {
    vibratedFor = rest.endsAt;
    if (document.visibilityState === 'visible' && navigator.vibrate) {
      try { navigator.vibrate([200, 100, 200]); } catch (e) { /* not on this device */ }
    }
  }
  document.body.classList.toggle('resting', !!showing);
  if (!showing) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    restBannerKey = '';
    $('#rest-say').textContent = '';
    return;
  }
  banner.classList.remove('hidden');

  const key = rest ? `rest|${rest.startedAt}|${rest.setId}|${over}` : `cue|${cue.setId}|${cue.text}`;
  banner.classList.toggle('over', over);
  if (key === restBannerKey) {
    const clockText = banner.querySelector('.restclock');
    if (clockText && rest) clockText.textContent = LiftLiveSession.clock(LiftLiveSession.remaining(rest, now));
    return;
  }
  const hadFocus = banner.contains(document.activeElement);
  restBannerKey = key;
  banner.innerHTML = '';

  const words = el('div', 'restwords');
  let announce;
  if (rest) {
    words.appendChild(el('div', 'resthead', over ? t('Rest over') : t('Rest')));
    if (over) {
      const next = rest.exerciseName ? t('Back to {name}', { name: rest.exerciseName }) : t('Next set');
      words.appendChild(el('div', 'restnext', next));
      announce = t('Rest over. {next}', { next });
    } else {
      words.appendChild(el('div', 'restclock', LiftLiveSession.clock(LiftLiveSession.remaining(rest, now))));
    }
  } else {
    words.appendChild(el('div', 'resthead', t('No rest')));
    words.appendChild(el('div', 'restnext', cue.text));
    announce = t('No rest. {cue}', { cue: cue.text });
  }
  banner.appendChild(words);

  const buttons = el('div', 'restbuttons');
  if (rest && !over) {
    buttons.appendChild(restButton('\u221215', t('Fifteen seconds less'), () => {
      restTimer.adjust(-LiftLiveSession.STEP_SECONDS, Date.now());
      restBannerKey = '';
      renderRestBanner();
    }));
    buttons.appendChild(restButton('+15', t('Fifteen seconds more'), () => {
      restTimer.adjust(LiftLiveSession.STEP_SECONDS, Date.now());
      restBannerKey = '';
      renderRestBanner();
    }));
  }
  const last = rest && !over ? [t('Skip'), t('Skip rest')] : [t('Done'), t('Done')];
  buttons.appendChild(restButton(last[0], last[1], () => { restTimer.skip(); renderRestBanner(); }));
  banner.appendChild(buttons);

  // Said once when it changes, never once a second: the clock is not in it.
  $('#rest-say').textContent = announce || '';
  if (hadFocus) {
    const target = banner.querySelector('.restbtn');
    if (target) target.focus({ preventScroll: true });
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') renderRestBanner();
});

function lastPerformed(ex, currentSession) {
  const key = matchKey(ex.name, ex.equipment);
  const found = [...workouts]
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .filter((s) => s.id !== currentSession.id)
    .flatMap((s) => s.exercises || [])
    .find((e) => matchKey(e.name, e.equipment) === key && (e.sets || []).length);
  return found || null;
}

function addSetPrompt(ex, f, side) {
  /* What to prefill from. On a side, the last set on that same side, so each
   * side carries its own numbers forward -- and, when there is not one yet,
   * the last set of any side, which is the "same as last" shortcut: the
   * second side starts from the first side's set, because most people match
   * the reps and adjust the weight. */
  const sets = ex.sets || [];
  const sameSide = side ? LiftSides.onSide(sets, side) : sets;
  // A coach's prescription for this side comes first: the next set it asks
  // for on this side is what the lifter is about to do.
  const asked = ex.prescribed
    ? LiftSides.prescribedSetFor(ex.prescribed, ex.eachSide, sets, side) : null;
  const last = asked || sameSide[sameSide.length - 1] || sets[sets.length - 1] || {};
  const set = { id: uid() };
  // Both is absent, never written out, and never defaulted to left.
  if (side) set.side = side;
  // The kind of the prescribed set this one answers, as a pre-filled set
  // carries it: what was asked, so the row can say "drop". See set-types.js.
  const askedKind = asked ? LiftSetTypes.kindOf(asked) : null;
  if (askedKind) set.kind = askedKind;
  if (f.weight) {
    const v = prompt(t('Weight (lb)'), last.weightLb != null ? last.weightLb : '');
    if (v === null) return;
    if (v !== '') set.weightLb = parseFloat(v);
  }
  if (f.reps) {
    // The set before is the best guess there is; the focus only has to answer
    // for the first one, where 5 and 10 are different training decisions.
    const seed = last.reps != null ? last.reps : (f.defaultReps != null ? f.defaultReps : '');
    const v = prompt(t('Reps'), seed);
    if (v === null) return;
    if (v !== '') set.reps = parseInt(v, 10);
  }
  if (f.rpe) {
    // Asked and typed in the scale the lifter reads, stored as RPE: a typed
    // RIR 2 is RPE 8, and outside 0 to 10 is not kept (effort.js).
    const scale = effortScale();
    const v = prompt(t('{label} (optional)', { label: LiftEffort.label(scale) }),
      asked && asked.rpe != null ? LiftEffort.text(asked.rpe, scale) : '');
    if (v) {
      const rpe = LiftEffort.rpe(parseFloat(v), scale);
      if (rpe != null) set.rpe = rpe;
    }
  }
  if (f.time) {
    const v = prompt(t('Time (mm:ss or seconds)'), asked && asked.durationSec != null ? asked.durationSec : '');
    if (v) set.durationSec = parseDuration(v);
  }
  if (f.dist) {
    const v = prompt(t('Distance (m)'), asked && asked.distanceMeters != null ? asked.distanceMeters : '');
    if (v) set.distanceMeters = parseFloat(v);
  }
  const empty = ['weightLb', 'reps', 'rpe', 'durationSec', 'distanceMeters']
    .every((k) => set[k] === undefined || isNaN(set[k]));
  if (empty) return;
  ex.sets = ex.sets || [];
  ex.sets.push(set);
  // Back to offering whichever side is behind now.
  delete sideChoice[ex.id];
  save(KEY.workouts, workouts);
  render();
}

function parseDuration(text) {
  const txt = String(text).trim();
  if (txt.includes(':')) {
    const [m, s] = txt.split(':');
    return (parseInt(m, 10) || 0) * 60 + (parseInt(s, 10) || 0);
  }
  return parseInt(txt, 10) || null;
}

function formatSet(s) {
  const parts = [];
  if (s.weightLb != null && s.reps != null) parts.push(`${s.weightLb} x ${s.reps}`);
  else {
    if (s.weightLb != null) parts.push(`${s.weightLb} lb`);
    if (s.reps != null) parts.push(tn('{count} rep', '{count} reps', s.reps));
  }
  // "@8", or "RIR 2" with Show effort as RIR on (effort.js). RPE is stored.
  if (s.rpe != null) parts.push(LiftEffort.inline(s.rpe, effortScale()));
  if (s.durationSec != null) {
    parts.push(s.durationSec >= 60
      ? `${Math.floor(s.durationSec / 60)}:${String(s.durationSec % 60).padStart(2, '0')}`
      : `${s.durationSec}s`);
  }
  if (s.distanceMeters != null) parts.push(`${s.distanceMeters} m`);
  // "185 x 5 L". Nothing is added for a set with no side: that is every set
  // logged before this, and most of them after it.
  const side = LiftSides.label(s);
  if (side) parts.push(side);
  return parts.length ? parts.join(' ') : '-';
}

$('#train-prev').onclick = () => { trainDate = shiftDate(trainDate, -1); resetPlanWeek(); render(); };
$('#train-next').onclick = () => { trainDate = shiftDate(trainDate, 1); resetPlanWeek(); render(); };
$('#train-start').onclick = () => {
  workouts.push({ id: uid(), date: trainDate, name: '', note: '', exercises: [], startedAt: Date.now() });
  save(KEY.workouts, workouts);
  render();
};


/* ---------------- routines ----------------
 *
 * Starter splits come from splits.json, the same file LIFT for iOS and Android
 * bundle. Adding one copies it into your routines, where it is yours to start
 * or delete; the rules are in routines.js. A routine starts on the day Train is
 * showing, as a workout with its sets already laid out.
 */

let starterRoutines = null;
let starterFile = null;
let startersError = false;
// The routine being edited, and the folder being arranged (its label, as
// byFolder names it). Where you are on the screen, not stored.
let editingRoutineId = null;
let arrangingFolder = null;
let copyInOpen = false;
// "Show all splits" after "Nothing ready-made fits that."
let showAllSplits = false;
let startersOpen = false;
// The one saved routine whose exercises are open, for "Superset with next".
// Not stored: it is where you are on the screen, not something you chose.
let openRoutineId = null;
// Routine exercises whose "Drop / rest-pause" sets are open, by id. Not stored
// either; an exercise that has a kind shows its sets whether or not it is here.
const openSetKinds = new Set();
// The routine whose "Duplicate routine" name panel is open. Not stored.
let duplicatingRoutineId = null;

async function loadStarterRoutines() {
  if (starterRoutines || startersError) return;
  try {
    const response = await fetch('splits.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    starterFile = await response.json();
    starterRoutines = LiftRoutines.parseStarters(starterFile, uid, Date.now());
  } catch (e) {
    // Costs the starter list and nothing else; writing your own still works.
    startersError = true;
  }
  if (currentTab === 'train') renderRoutines();
}

function startRoutine(routine) {
  workouts.push(LiftRoutines.toSession(routine, trainDate, uid, Date.now()));
  save(KEY.workouts, workouts);
  render();
  const list = $('#session-list');
  if (list.lastElementChild) list.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function saveAsRoutine(session) {
  const name = prompt(t('Name this routine'), session.name || '');
  if (name === null) return;
  const routine = LiftRoutines.fromSession(session, name, '', uid, Date.now());
  // Stored as it would be read back: a group of one is not kept.
  LiftSetTypes.regroup(routine.exercises);
  routines.push(routine);
  save(KEY.routines, routines);
  render();
}

function routineRow(routine, button) {
  const row = el('div', 'entry');
  const info = el('div');
  info.appendChild(el('div', null, routine.name));
  info.appendChild(el('div', 'muted',
    t('{exercises} - {sets} sets', { exercises: tn('{count} exercise', '{count} exercises', routine.exercises.length), sets: LiftRoutines.setCount(routine) })));
  row.appendChild(info);
  row.appendChild(button);
  return row;
}

/* "3 x 10", "3 sets", "1 set · 45s": what a routine exercise lays out --
 * then its drop and rest-pause sets, by number: "4 x 8 · 185 lb · set 3 drop,
 * set 4 rest-pause" (LiftSetTypes.routineSetKindsLine, LIFT for Android's
 * words). */
function routineTargets(e) {
  const count = Math.max(e.targetSets || 0, 1);
  const parts = [e.targetReps != null ? `${count} x ${e.targetReps}` : tn('{count} set', '{count} sets', count)];
  if (e.targetWeightLb != null) parts.push(`${e.targetWeightLb} lb`);
  if (e.targetDurationSec != null) parts.push(formatSet({ durationSec: e.targetDurationSec }));
  const kinds = LiftSetTypes.routineSetKindsLine(e);
  if (kinds) parts.push(kinds);
  return parts.join(' \u00b7 ');
}

/* A saved routine's exercises, opened from its row, with the two things this
 * build lets you change in a routine: which of them are done together, and
 * which sets are drop or rest-pause.
 *
 * "Superset with next" is on every exercise but the last, and joins it to the
 * next one -- or splits them, when they are already together. Joining onto a
 * superset makes a circuit. The rules, and the tests, are
 * LiftSetTypes.setGroupedWithNext, Coach web's own.
 *
 * "Drop / rest-pause" is beside it on an exercise of two sets or more, and
 * opens a Straight / Drop / Rest-pause choice for each set after the first --
 * the first has no set before it to drop from. Closed until asked for, so the
 * screen is unchanged for someone who never uses it, and open whenever a set
 * has a kind, so a kind is never set where it cannot be seen. A routine
 * stores a set count (LIFT for Android's shape), so the kinds are stored
 * beside it by position, `setKinds`; the rules are LiftSetTypes'. */
function routineSetKindsPanel(e) {
  const panel = el('div', 'setkinds');
  const count = LiftSetTypes.routineSetCount(e);
  const choices = [[null, t('Straight')], [LiftSetTypes.DROP, t('Drop')], [LiftSetTypes.REST_PAUSE, t('Rest-pause')]];
  for (let n = 1; n < count; n++) {
    const row = el('div', 'setkind');
    row.appendChild(el('span', 'muted', t('Set {n}', { n: n + 1 })));
    const group = el('div', 'chips');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('Set {n} of {name}', { n: n + 1, name: e.name }));
    const current = LiftSetTypes.routineSetKindAt(e, n);
    choices.forEach(([kind, label]) => {
      const on = current === kind;
      const chip = el('button', 'chip' + (on ? ' on' : ''), label);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(on));
      chip.onclick = () => {
        if (on) return;
        // Kept open after the last kind is set back to Straight, rather than
        // closing under the finger that did it.
        openSetKinds.add(e.id);
        LiftSetTypes.setRoutineSetKind(e, n, kind);
        save(KEY.routines, routines);
        render();
      };
      group.appendChild(chip);
    });
    row.appendChild(group);
    panel.appendChild(row);
  }
  return panel;
}

function routineExercises(routine, editing) {
  const list = el('div', 'routine-exercises');
  const labels = LiftSetTypes.groupLabels(routine.exercises);
  routine.exercises.forEach((e, i) => {
    const block = el('div', 'exercise');
    groupHeading(block, labels[i]);
    block.appendChild(exerciseHeading(e, labels[i]));
    if (editing) block.appendChild(routineTargetFields(routine, e, i));
    else block.appendChild(el('p', 'muted', routineTargets(e)));
    const actions = el('div', 'exercise-actions');
    if (i + 1 < routine.exercises.length) {
      const joined = LiftSetTypes.groupedWithNext(routine.exercises, i);
      const chip = el('button', 'chip' + (joined ? ' on' : ''), t('Superset with next'));
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(joined));
      chip.title = joined
        ? t('Done round by round with the next exercise, then the rest')
        : t('Do this and the next exercise back to back, then rest');
      chip.onclick = () => {
        LiftSetTypes.setGroupedWithNext(routine.exercises, i, !joined);
        save(KEY.routines, routines);
        render();
      };
      actions.appendChild(chip);
    }
    // A coach's per-set list carries its own kinds; a routine of yours never
    // has one, but this is not the place to give it a second set of them.
    const kindable = LiftSetTypes.routineSetCount(e) >= 2 && !Array.isArray(e.prescribed);
    const hasKinds = !!LiftSetTypes.routineSetKinds(e);
    const kindsOpen = kindable && (hasKinds || openSetKinds.has(e.id));
    if (kindable && !hasKinds) {
      const chip = el('button', 'chip' + (kindsOpen ? ' on' : ''), t('Drop / rest-pause'));
      chip.type = 'button';
      chip.setAttribute('aria-expanded', String(kindsOpen));
      chip.title = kindsOpen ? t('Hide the choice for each set') : t('Make a set after the first a drop set or rest-pause');
      chip.onclick = () => {
        if (kindsOpen) openSetKinds.delete(e.id);
        else openSetKinds.add(e.id);
        render();
      };
      actions.appendChild(chip);
    }
    if (editing) {
      const remove = el('button', 'ghost', t('Remove'));
      remove.setAttribute('aria-label', t('Remove {name}', { name: e.name }));
      remove.onclick = () => {
        LiftRoutines.removeExercise(routine, i);
        save(KEY.routines, routines);
        render();
      };
      actions.appendChild(remove);
    }
    if (actions.childNodes.length) block.appendChild(actions);
    if (kindsOpen) block.appendChild(routineSetKindsPanel(e));
    list.appendChild(block);
  });
  return list;
}

/* The routine editor's numbers for one exercise: sets, reps, weight, effort
 * (RPE or RIR, stored as RPE: effort.js), time and distance. Blank stays
 * blank, never 0: a blank target is laid out as a set with nothing in it. */
function routineTargetFields(routine, e, i) {
  const grid = el('div', 'targetgrid');
  const scale = effortScale();
  const field = (label, key, read, show) => {
    const wrap = el('label', 'targetfield');
    wrap.appendChild(el('span', 'muted small', label));
    const input = el('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = e[key] != null ? show(e[key]) : '';
    input.setAttribute('aria-label', `${e.name}, ${label}`);
    input.onchange = () => {
      const text = input.value.trim();
      const v = text === '' ? null : read(text);
      if (v == null) e[key] = null; else e[key] = v;
      LiftSetTypes.normaliseRecords([routine]);
      save(KEY.routines, routines);
      render();
    };
    wrap.appendChild(input);
    grid.appendChild(wrap);
  };
  const whole = (t) => { const v = parseInt(t, 10); return v > 0 ? v : null; };
  const positive = (t) => { const v = parseFloat(t); return isFinite(v) && v > 0 ? v : null; };
  field(t('Sets'), 'targetSets', whole, String);
  field(t('Reps'), 'targetReps', whole, String);
  field(t('Weight (lb)'), 'targetWeightLb', positive, String);
  field(LiftEffort.label(scale), 'targetRpe', (t) => LiftEffort.rpe(parseFloat(t), scale),
    (v) => LiftEffort.text(v, scale));
  field(t('Time (mm:ss)'), 'targetDurationSec', (t) => parseDuration(t) || null,
    (v) => formatSet({ durationSec: v }));
  field(t('Distance (m)'), 'targetDistanceMeters', positive, String);
  return grid;
}

/* The routine editor: its name, its exercises in order with their numbers,
 * Add exercise (the Add Exercise picker), Remove, and the set-type and side
 * controls each exercise already had. Changes save as they are made; Done
 * closes it. LIFT superproject spec 2026-12-02 item 28. */
function routineEditor(routine) {
  const panel = el('div', 'routine-editor');
  const label = el('label', null, t('Name'));
  const name = el('input');
  name.type = 'text';
  name.id = `routine-name-${routine.id}`;
  label.htmlFor = name.id;
  name.value = routine.name;
  name.onchange = () => { LiftRoutines.rename(routine, name.value); save(KEY.routines, routines); render(); };
  panel.appendChild(label);
  panel.appendChild(name);
  panel.appendChild(routineExercises(routine, true));
  const add = el('button', 'ghost wide', t('Add exercise'));
  add.onclick = () => openExercisePicker(null, (exName, equipment) => {
    routine.exercises.push(LiftRoutines.newExercise(exName, equipment, uid));
    save(KEY.routines, routines);
    render();
  });
  panel.appendChild(add);
  const done = el('button', 'wide', t('Done'));
  done.onclick = () => { editingRoutineId = null; render(); };
  panel.appendChild(done);
  return panel;
}

/* Arrange: a folder's routines as sections of exercises. Drag an exercise to
 * reorder it, or onto another routine to move it there; the same as a menu per
 * exercise (Move up / Move down / Move to Pull) for the keyboard and screen
 * readers. "Copy a routine in" copies one from another folder. A moved
 * exercise leaves its superset (routines.js). */
let dragging = null;

function arrangePanel(folderLabel, listed) {
  const panel = el('div', 'arrange');
  const folderValue = listed.some((r) => !(r.folder || '').trim()) ? '' : (listed[0].folder || '').trim();
  const moveTo = (from, index, to, toIndex) => {
    LiftRoutines.moveExercise(from, index, to, toIndex);
    save(KEY.routines, routines);
    render();
  };
  listed.forEach((routine) => {
    const section = el('div', 'arrange-routine');
    section.appendChild(el('strong', null, routine.name));
    section.addEventListener('dragover', (ev) => { if (dragging) ev.preventDefault(); });
    section.addEventListener('drop', (ev) => {
      if (!dragging || ev.defaultPrevented) return;
      ev.preventDefault();
      const from = routines.find((r) => r.id === dragging.routineId);
      if (from) moveTo(from, dragging.index, routine, routine.exercises.length);
      dragging = null;
    });
    if (!routine.exercises.length) section.appendChild(el('p', 'muted small', t('No exercises. Drag one here.')));
    routine.exercises.forEach((e, i) => {
      const item = el('div', 'arrange-item');
      item.draggable = true;
      item.addEventListener('dragstart', (ev) => {
        dragging = { routineId: routine.id, index: i };
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', e.name);
      });
      item.addEventListener('dragend', () => { dragging = null; });
      item.addEventListener('dragover', (ev) => { if (dragging) ev.preventDefault(); });
      item.addEventListener('drop', (ev) => {
        if (!dragging) return;
        ev.preventDefault();
        // It takes the place of the exercise it was dropped on.
        const from = routines.find((r) => r.id === dragging.routineId);
        if (from) moveTo(from, dragging.index, routine, i);
        dragging = null;
      });
      item.appendChild(el('span', 'grip', '\u2630'));
      const text = el('span', null, e.equipment ? `${e.name} (${e.equipment})` : e.name);
      item.appendChild(text);
      const menu = el('select');
      menu.setAttribute('aria-label', t('Move {name}', { name: e.name }));
      const options = [['', t('Move\u2026')]];
      if (i > 0) options.push(['up', t('Move up')]);
      if (i + 1 < routine.exercises.length) options.push(['down', t('Move down')]);
      listed.filter((r) => r !== routine).forEach((r) => options.push([`to:${r.id}`, t('Move to {name}', { name: r.name })]));
      options.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; menu.appendChild(o); });
      menu.onchange = () => {
        const v = menu.value;
        if (v === 'up') moveTo(routine, i, routine, i - 1);
        else if (v === 'down') moveTo(routine, i, routine, i + 1);
        else if (v.startsWith('to:')) {
          const to = routines.find((r) => r.id === v.slice(3));
          if (to) moveTo(routine, i, to, to.exercises.length);
        }
      };
      item.appendChild(menu);
      section.appendChild(item);
    });
    panel.appendChild(section);
  });

  const others = routines.filter((r) => (r.folder || '').trim().toLowerCase() !== folderValue.toLowerCase());
  if (others.length) {
    const copy = el('button', 'ghost wide', t('Copy a routine in'));
    copy.setAttribute('aria-expanded', String(copyInOpen));
    copy.onclick = () => { copyInOpen = !copyInOpen; render(); };
    panel.appendChild(copy);
    if (copyInOpen) {
      LiftRoutines.byFolder(others).forEach((group) => {
        panel.appendChild(el('div', 'muted small', group.folder));
        group.routines.forEach((r) => {
          const b = el('button', 'chip wide', r.name);
          b.setAttribute('aria-label', t('Copy {name} from {from} into {to}', { name: r.name, from: group.folder, to: folderLabel }));
          b.onclick = () => {
            routines.push(LiftRoutines.copyInto(r, folderValue, routines, uid, Date.now()));
            save(KEY.routines, routines);
            copyInOpen = false;
            render();
          };
          panel.appendChild(b);
        });
      });
    }
  }
  const done = el('button', 'wide', t('Done'));
  done.onclick = () => { arrangingFolder = null; copyInOpen = false; render(); };
  panel.appendChild(done);
  return panel;
}

/* The lifter's own sessions, without a coach's: rotation.js and
 * progression.js both read only these. */
const ownSessions = () => LiftRotation.ownSessions(workouts, training, templates);

/* "Up next: Pull · Push/Pull/Legs", on today while nothing has been logged on
 * it and no coach has booked it: the next routine of the rotation most
 * recently trained (rotation.js). A suggestion, started by a tap the way any
 * routine is. Only today, because a rotation's next step is about now: on a
 * day gone by it would be a guess about what came after. LIFT iOS's
 * UpNextBanner. */
function renderUpNext() {
  const wrap = $('#up-next');
  wrap.innerHTML = '';
  if (trainDate !== todayKey() || prescribedFor(trainDate).length) return;
  if (sessionsFor(trainDate).some((s) => (s.exercises || []).length)) return;
  const current = LiftRotation.current(routines, ownSessions());
  const routine = current && routines.find((r) => r.id === current.upNext.routineId);
  if (!routine) return;
  const go = el('button', 'wide ghost', t('Up next: {name} \u00b7 {folder}', { name: routine.name, folder: current.folder }));
  go.onclick = () => startRoutine(routine);
  wrap.appendChild(go);
}

/* The next weight for an exercise started from one of your own routines, with
 * why (progression.js), and "Use" to put it in the sets not yet done. None
 * for a coach's session: the coach sets those numbers. LIFT iOS's
 * ProgressionHint. */
function progressionHint(session, ex, sided) {
  const weeks = LiftDeload.readWeeks(localStorage);
  const ctx = {
    routines, workouts, training, templates, today: todayKey(),
    enabled: LiftProgression.enabled(localStorage), perSide: sided,
    // Days in a lighter week are not read; a dumbbell lift steps by the
    // current gym's dumbbells.
    skip: (key) => LiftDeload.inside(weeks, key),
    dumbbells: LiftGyms.now(localStorage, uid).dumbbells,
  };
  // During a lighter week: "Lighter week: 165 lb, 2 sets of 8. About 10%
  // under 185 lb." "Use" fills the weight; the set count is words.
  if (LiftDeload.active(weeks, todayKey())) {
    const light = LiftProgression.lighter(session, ex, ctx);
    if (!light) return null;
    const box = el('div', 'progression');
    box.appendChild(el('p', 'muted', LiftDeload.line(light.weight, light.from, light.sets, light.reps, 'lb')));
    const open = LiftProgression.openSets(ex, LiftProgression.routineExercise(session, ex, ctx), light.weight);
    if (open.length) {
      const use = el('button', 'ghost', t('Use {weight} lb', { weight: LiftProgression.text(light.weight) }));
      use.onclick = () => {
        open.forEach((st) => { st.weightLb = light.weight; });
        save(KEY.workouts, workouts);
        render();
      };
      box.appendChild(use);
    }
    return box;
  }
  const next = LiftProgression.suggestion(session, ex, ctx);
  if (!next) return null;
  const box = el('div', 'progression');
  box.appendChild(el('p', 'muted', LiftProgression.line(next, 'lb')));
  const weight = LiftProgression.weightOf(next);
  const open = LiftProgression.openSets(ex, LiftProgression.routineExercise(session, ex, ctx), weight);
  if (open.length) {
    const use = el('button', 'ghost', LiftProgression.buttonText(next, 'lb'));
    use.onclick = () => {
      open.forEach((st) => { st.weightLb = weight; });
      save(KEY.workouts, workouts);
      render();
    };
    box.appendChild(use);
  }
  return box;
}

/* "Warmups for 225 lb: 45 x 10 · 90 x 5 · 135 x 3 · 180 x 2" and Add, under
 * the next-weight line, while the exercise has a working weight and no
 * warm-up yet (warmup.js). Shown for a coach's session too: warm-ups are not
 * prescribed, and PLAN-FORMAT never sends one. */
function warmupHint(ex, gym, sided) {
  const s = LiftWarmup.suggestion(ex, gym, { enabled: LiftWarmup.enabled(localStorage), perSide: sided, unit: 'lb' });
  if (!s) return null;
  const box = el('div', 'progression');
  box.appendChild(el('p', 'muted', s.line));
  const add = el('button', 'ghost', t('Add'));
  add.setAttribute('aria-label', t('Add warmups for {name}', { name: ex.name }));
  add.onclick = () => {
    ex.sets = LiftWarmup.withRamp(ex, s.steps, uid);
    save(KEY.workouts, workouts);
    render();
  };
  box.appendChild(add);
  return box;
}

/* "Duplicate routine": the name, then Duplicate. The copy keeps the
 * original's folder, so in a named folder it takes a turn in that rotation,
 * and the panel says so. It opens in the routine's exercises, where its
 * supersets and drop sets can be changed; its sets are what they were. */
function duplicateRoutinePanel(routine) {
  const panel = el('div', 'card duppanel');
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-labelledby', 'dup-routine-title');
  const title = el('strong', null, LiftDuplicate.ROUTINE_TITLE);
  title.id = 'dup-routine-title';
  panel.appendChild(title);
  const label = el('label', null, t('Name'));
  label.htmlFor = 'dup-routine-name';
  panel.appendChild(label);
  const field = el('input');
  field.type = 'text';
  field.id = 'dup-routine-name';
  field.autocomplete = 'off';
  field.value = LiftDuplicate.routineName(routine, routines);
  panel.appendChild(field);
  const sentence = LiftDuplicate.folderSentence(routine);
  if (sentence) panel.appendChild(el('p', 'muted', sentence));
  const go = el('button', 'wide', t('Duplicate'));
  go.type = 'button';
  const sync = () => { go.disabled = !LiftDuplicate.routineNameOk(field.value); };
  field.addEventListener('input', sync);
  sync();
  const finish = () => {
    if (!LiftDuplicate.routineNameOk(field.value)) return;
    const copy = LiftDuplicate.routine(routine, field.value, uid, Date.now());
    routines.push(copy);
    save(KEY.routines, routines);
    duplicatingRoutineId = null;
    openRoutineId = copy.id;
    render();
    const opened = document.querySelector('#routine-list .routinehead[aria-expanded="true"]');
    if (opened) { opened.focus({ preventScroll: true }); opened.scrollIntoView({ block: 'nearest' }); }
  };
  go.onclick = finish;
  // Enter duplicates, as the button does. Its default is stopped: focus moves
  // to the copy's name during this keydown, and the key's own press would
  // land on it and close the copy straight away.
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    finish();
  });
  const cancel = el('button', 'wide ghost', t('Cancel'));
  cancel.type = 'button';
  cancel.onclick = () => { duplicatingRoutineId = null; render(); };
  panel.appendChild(go);
  panel.appendChild(cancel);
  return panel;
}

function renderRoutines() {
  const wrap = $('#routine-list');
  wrap.innerHTML = '';
  if (!starterRoutines && !startersError) loadStarterRoutines();

  if (routines.length) {
    const card = el('div', 'card');
    card.appendChild(el('strong', null, t('Your routines')));
    // A named folder is a rotation (rotation.js): listed in its order, with
    // the routine after the last one started from it marked Up next.
    const upNext = LiftRotation.upNextIds(routines, ownSessions());
    let rotationSaid = false;
    LiftRoutines.byFolder(routines).forEach((group) => {
      const head = el('div', 'mealhead');
      head.appendChild(el('span', null, group.folder));
      const arranging = arrangingFolder === group.folder;
      const arrange = el('button', 'ghost small', arranging ? t('Done') : t('Arrange'));
      arrange.setAttribute('aria-label', arranging ? t('Done arranging {folder}', { folder: group.folder }) : t('Arrange {folder}', { folder: group.folder }));
      arrange.onclick = () => {
        arrangingFolder = arranging ? null : group.folder;
        editingRoutineId = null;
        copyInOpen = false;
        render();
      };
      const right = el('span', 'folderhead-right');
      right.appendChild(el('span', null, String(group.routines.length)));
      right.appendChild(arrange);
      head.appendChild(right);
      card.appendChild(head);
      const isDefault = group.routines.some((r) => !(r.folder || '').trim());
      const listed = LiftRotation.listed(isDefault ? '' : group.folder, group.routines);
      if (arranging) {
        card.appendChild(arrangePanel(group.folder, listed));
        return;
      }
      listed.forEach((routine) => {
        const go = el('button', 'ghost', t('Start'));
        go.onclick = () => startRoutine(routine);
        const row = routineRow(routine, go);
        // The name opens the routine's exercises, where a superset is made.
        const open = openRoutineId === routine.id;
        const head = el('button', 'routinehead');
        head.type = 'button';
        head.setAttribute('aria-expanded', String(open));
        const name = el('div', null, routine.name);
        if (upNext.has(routine.id)) {
          name.appendChild(document.createTextNode(' '));
          name.appendChild(el('span', 'upnext', t('Up next')));
        }
        head.appendChild(name);
        const count = el('div', 'muted', row.firstChild.lastChild.textContent);
        count.appendChild(el('span', 'routinehead-hint', open ? t(' \u00b7 Hide exercises') : t(' \u00b7 Exercises')));
        head.appendChild(count);
        head.onclick = () => { openRoutineId = open ? null : routine.id; render(); };
        row.replaceChild(head, row.firstChild);
        // Duplicate asks for the copy's name first (duplicate.js, spec
        // section 31); Edit renames it later, like any routine.
        const dup = el('button', 'ghost', t('Duplicate'));
        dup.type = 'button';
        dup.setAttribute('aria-label', LiftDuplicate.actionName(routine.name));
        dup.setAttribute('aria-expanded', String(duplicatingRoutineId === routine.id));
        dup.onclick = () => {
          duplicatingRoutineId = duplicatingRoutineId === routine.id ? null : routine.id;
          render();
          const field = $('#dup-routine-name');
          if (field) { field.focus(); field.select(); }
        };
        const drop = el('button', 'x', '×');
        drop.setAttribute('aria-label', t('Delete {name}', { name: routine.name }));
        drop.onclick = () => {
          if (!confirm(t('Delete the routine "{name}"? Workouts you already logged from it stay.', { name: routine.name }))) return;
          routines = routines.filter((r) => r.id !== routine.id);
          save(KEY.routines, routines);
          render();
        };
        // Edit, Start, Duplicate and Delete as one group, which wraps under
        // the name on a phone rather than squeezing it.
        const edit = el('button', 'ghost', t('Edit'));
        edit.setAttribute('aria-label', t('Edit {name}', { name: routine.name }));
        edit.onclick = () => { editingRoutineId = editingRoutineId === routine.id ? null : routine.id; render(); };
        const buttons = el('div', 'routineactions');
        buttons.appendChild(edit);
        buttons.appendChild(go);
        buttons.appendChild(dup);
        buttons.appendChild(drop);
        row.classList.add('routinerow');
        row.appendChild(buttons);
        card.appendChild(row);
        if (duplicatingRoutineId === routine.id) card.appendChild(duplicateRoutinePanel(routine));
        if (editingRoutineId === routine.id) card.appendChild(routineEditor(routine));
        else if (open) card.appendChild(routineExercises(routine));
      });
      // Said once, under the first folder it applies to.
      if (!rotationSaid && listed.some((r) => upNext.has(r.id))) {
        rotationSaid = true;
        card.appendChild(el('p', 'muted small',
          t('A folder is a rotation: Up next is the routine after the last one you started from it.')));
      }
    });
    wrap.appendChild(card);
  }

  const unclaimed = (starterRoutines || []).filter((s) => !LiftRoutines.alreadySaved(s, routines));
  if (starterRoutines && starterRoutines.length) wrap.appendChild(startersCard(unclaimed));
}

/* Ready-made routines, picked by days a week and the current gym's equipment
 * (split-picks.js): the strength splits that fit, each with its routines and
 * their exercises shown before anything is saved, and one button to add them.
 * Then Mobility and runs, which fit any week, one at a time as before. */
function startersCard(unclaimed) {
  // Closed until asked for: open, the list pushes the day's own workout off
  // the bottom of a phone screen.
  const card = el('details', 'card starters');
  card.open = startersOpen;
  card.ontoggle = () => { startersOpen = card.open; };
  card.appendChild(el('summary', null, t('Starter routines ({n})', { n: unclaimed.length })));

  const days = LiftSplitPicks.days(localStorage);
  const gym = LiftGyms.now(localStorage, uid);
  card.appendChild(el('div', 'muted small', t('Days a week')));
  const dayChips = el('div', 'chips');
  dayChips.setAttribute('role', 'group');
  dayChips.setAttribute('aria-label', t('Days a week'));
  chips(dayChips, LiftSplitPicks.DAY_CHOICES.map((d) => ({ label: String(d), d })),
    (i) => i.d === days,
    (i) => { LiftSplitPicks.setDays(i.d, localStorage); showAllSplits = false; render(); });
  card.appendChild(dayChips);
  const where = el('p', 'muted small');
  where.appendChild(document.createTextNode(t('With your equipment at {gym} \u00b7 ', { gym: gym.name })));
  const change = el('button', 'linkbutton', t('Change'));
  change.onclick = () => {
    openGymParts.add('all:gyms');
    openGymParts.add(`${gym.id}:gym`);
    openGymParts.add(`${gym.id}:equipment`);
    showTab('home');
    const target = $('#training-settings');
    if (target) target.scrollIntoView({ block: 'start' });
  };
  where.appendChild(change);
  card.appendChild(where);

  const strength = LiftSplitPicks.splits(starterFile);
  const fits = LiftSplitPicks.fitting(strength, days, [...gym.notOwned]);
  const shown = fits.length ? fits : showAllSplits ? strength : [];
  if (!fits.length) {
    const none = el('p', null, LiftSplitPicks.NOTHING_FITS + ' ');
    if (!showAllSplits) {
      const all = el('button', 'linkbutton', LiftSplitPicks.SHOW_ALL);
      all.onclick = () => { showAllSplits = true; render(); };
      none.appendChild(all);
    }
    card.appendChild(none);
  }
  shown.forEach((split) => {
    const head = el('div', 'mealhead');
    head.appendChild(el('span', null, split.folder));
    card.appendChild(head);
    const members = starterRoutines.filter((r) => r.folder === split.folder);
    members.forEach((starter) => {
      const box = el('div', 'starter-preview');
      box.appendChild(el('div', null, starter.name));
      const ul = el('ul', 'muted small');
      starter.exercises.forEach((e) => ul.appendChild(el('li', null, `${e.name} \u00b7 ${routineTargets(e)}`)));
      box.appendChild(ul);
      card.appendChild(box);
    });
    const missing = members.filter((r) => !LiftRoutines.alreadySaved(r, routines));
    if (missing.length) {
      const add = el('button', 'ghost wide', LiftSplitPicks.addText(missing.length));
      add.setAttribute('aria-label', t('{add} from {folder}', { add: LiftSplitPicks.addText(missing.length), folder: split.folder }));
      add.onclick = () => {
        // It skips any already saved.
        missing.forEach((r) => routines.push(LiftRoutines.copyOf(r, uid, Date.now())));
        save(KEY.routines, routines);
        render();
      };
      card.appendChild(add);
    } else {
      card.appendChild(el('p', 'muted small', t('Added to your routines.')));
    }
  });

  const otherFolders = LiftSplitPicks.otherFolders(starterFile);
  const others = unclaimed.filter((r) => otherFolders.includes(r.folder));
  if (others.length) {
    card.appendChild(el('h3', 'platehead', LiftSplitPicks.OTHERS_HEADING));
    LiftRoutines.byFolder(others).forEach((group) => {
      const head = el('div', 'mealhead');
      head.appendChild(el('span', null, group.folder));
      card.appendChild(head);
      group.routines.forEach((starter) => {
        const add = el('button', 'ghost', t('Add'));
        add.setAttribute('aria-label', t('Add {name} from {folder}', { name: starter.name, folder: group.folder }));
        add.onclick = () => {
          routines.push(LiftRoutines.copyOf(starter, uid, Date.now()));
          save(KEY.routines, routines);
          render();
        };
        const row = routineRow(starter, add);
        row.firstChild.appendChild(el('div', 'muted small clamp', starter.exercises.map((e) => e.name).join(', ')));
        card.appendChild(row);
      });
    });
  }
  return card;
}

/* ---------------- outdoor ----------------
 *
 * GPS runs, walks and hikes, recorded by the browser. The rules -- which fixes
 * to keep, distance, bests, drawing -- are outdoor.js, shared in spirit with
 * LIFT for iOS and Android and tested by node.
 *
 * A browser is not a phone app here, and the card says so: it only reads GPS
 * while the page is on screen. Locking the phone or switching apps pauses the
 * route, so the recording screen asks for a wake lock to keep the screen on,
 * and tells you when the signal has gone quiet.
 *
 * The route is a line on a plain canvas, unless the person has downloaded the
 * streets around it (Maps, on Home): then it is drawn over them, by
 * map/map.js. A map that fetched tiles as it was looked at would send your
 * location to a tile server on every run, and this app sends nothing anywhere
 * you did not ask it to. So a map is drawn only from saved streets, never
 * asks for one, and the only request is the download the person starts.
 */

LiftMap.configure({
  cachePrefix: 'lift-map-',
  storageKey: 'lift.mapAreas',
  base: '/lift/map/',
});

/* MapLibre GL JS is 1 MB, so it is not a startup script: it is fetched from
 * this site (and kept by the service worker) the first time a route is drawn
 * with a downloaded area in the store. Until it arrives, and for good where
 * there is no WebGL, the route is the plain line. */
let mapEngineLoading = null;
let mapEngineFailed = false;

function loadMapEngine() {
  if (window.maplibregl) return Promise.resolve();
  if (mapEngineFailed) return Promise.reject(new Error('map engine'));
  if (!mapEngineLoading) {
    mapEngineLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'map/maplibre-gl.js';
      script.onload = resolve;
      script.onerror = () => { script.remove(); mapEngineLoading = null; mapEngineFailed = true; reject(new Error('map engine')); };
      document.head.appendChild(script);
    });
  }
  return mapEngineLoading;
}

/* Each box a route is drawn into, with its view and the route last given it. */
const routeViews = new Map();

/* The plain line, in a canvas of its own inside the box. */
function plainRoute(box, route, aspect, emptyText) {
  const canvas = el('canvas', 'route');
  box.appendChild(canvas);
  drawRoute(canvas, route, aspect, emptyText);
}

/* Draws a route into a box: over the downloaded streets that cover it, else
 * the plain line (drawRoute). Called again as a recording grows, which moves
 * the map only when the route's bounds change. */
function showRoute(box, route, aspect, emptyText) {
  const dark = LiftAppearance.resolved() === 'dark';
  const held = routeViews.get(box);
  if (held) {
    held.route = route;
    held.view.update(route, { dark });
  } else {
    const entry = { route, view: null };
    entry.view = LiftMap.mount(box, route, {
      aspect,
      dark,
      fallback: (container, points) => plainRoute(container, points, aspect, emptyText),
    });
    routeViews.set(box, entry);
  }
  if (!window.maplibregl && route && route.length >= 2 && LiftMap.areas().length) refreshRoutes();
}

/* Lets go of a box's map (its WebGL context), as a screen closes. */
function dropRoute(box) {
  const held = routeViews.get(box);
  if (!held) return;
  held.view.destroy();
  routeViews.delete(box);
}

/* Every route on screen decides again: the engine has arrived, or an area has
 * finished or gone. */
function refreshRoutes() {
  loadMapEngine().then(() => {
    const dark = LiftAppearance.resolved() === 'dark';
    routeViews.forEach((held) => held.view.update(held.route, { dark }));
  }, () => { /* no engine: the plain line stays */ });
}

const outdoorLabel = (type) => (LiftOutdoor.TYPES.find((t) => t.key === type) || { label: t('Outdoor') }).label;
const outdoorOn = (day) => outdoor
  .filter((a) => dateKey(new Date(a.startedAtEpochMs)) === day)
  .sort((a, b) => a.startedAtEpochMs - b.startedAtEpochMs);
const distanceUnit = () => (settings.distanceUnit === 'kilometers' ? 'kilometers' : 'miles');
const activityDate = (ms) => new Date(ms).toLocaleDateString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()), { weekday: 'short', month: 'short', day: 'numeric' });

function outdoorPace(a) {
  const pace = LiftOutdoor.paceSecondsPerMeter(a);
  return pace && a.distanceMeters >= LiftOutdoor.MINIMUM_PACE_DISTANCE_METERS
    ? LiftOutdoor.paceText(pace, distanceUnit()) : '—';
}

function outdoorSummary(a) {
  const ms = LiftOutdoor.durationMs(a);
  return `${LiftOutdoor.distanceText(a.distanceMeters, distanceUnit())} - ${ms != null ? LiftOutdoor.durationText(ms) : '—'}`;
}

function statGrid(parent, stats) {
  const grid = el('div', 'stats');
  stats.forEach(([label, value]) => {
    const cell = el('div');
    cell.appendChild(el('div', 'muted small', label));
    cell.appendChild(el('div', 'stat', value));
    grid.appendChild(cell);
  });
  parent.appendChild(grid);
}

/** Draws a route at the canvas's own width and the given width:height. */
function drawRoute(canvas, route, aspect, emptyText) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth;
  const h = Math.round(w / aspect);
  canvas.drawnWidth = canvas.clientWidth;
  canvas.redraw = () => drawRoute(canvas, route, aspect, emptyText);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!route || route.length < 2) {
    ctx.fillStyle = LiftAppearance.cssColor('var(--muted)');
    ctx.font = '15px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(emptyText || t('No route recorded'), w / 2, h / 2);
    return;
  }

  const pts = LiftOutdoor.project(route, w, h);
  const accent = LiftAppearance.cssColor('var(--accent)');
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();

  const dot = (p, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); };
  dot(pts[0], 5, LiftAppearance.cssColor('var(--accent-2)'));
  dot(pts[pts.length - 1], 6, accent);
}

/* The Last route card's box, kept across renders. render() runs after every
 * tap on this tab, and a map torn down and made again shows a blank frame while
 * its style loads. The box (and the map inside it) is carried into the rebuilt
 * card when it holds the same route; a different route, or none, lets it go. */
let lastRouteBox = null;
let lastRouteKey = '';

/* A cheap fingerprint of a route: how many points, and where it starts and ends. */
const routeKey = (route) => (route && route.length ? `${route.length}|${route[0]}|${route[route.length - 1]}` : '');

function renderOutdoor() {
  const wrap = $('#outdoor-section');
  const last = LiftOutdoor.lastRoute(outdoor);
  const keep = last && lastRouteBox && routeViews.has(lastRouteBox) && routeKey(last.route) === lastRouteKey
    ? lastRouteBox : null;
  routeViews.forEach((held, box) => { if (box !== keep && (!box.isConnected || wrap.contains(box))) dropRoute(box); });
  if (!keep) lastRouteBox = null;
  wrap.innerHTML = '';
  const unit = distanceUnit();
  let drawRouteAfter = null;

  // Start, and the day's activities.
  const card = el('div', 'card');
  const head = el('div', 'cardhead');
  head.appendChild(el('span', 'muted', t('Record a route')));
  const units = el('div', 'chips');
  chips(units, [{ label: 'mi', v: 'miles' }, { label: 'km', v: 'kilometers' }],
    (i) => i.v === unit,
    (i) => { settings.distanceUnit = i.v; save(KEY.settings, settings); render(); });
  head.appendChild(units);
  card.appendChild(head);

  const buttons = el('div', 'row');
  LiftOutdoor.TYPES.forEach((type) => {
    const b = el('button', null, type.label);
    b.onclick = () => startRecording(type.key);
    // One run at a time: while one records, the card below is that run.
    if (recording) b.disabled = true;
    buttons.appendChild(b);
  });
  card.appendChild(buttons);

  if (!navigator.geolocation) {
    card.appendChild(el('p', 'muted', t("This browser can't read your location, so it can't record a route.")));
    buttons.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  }

  outdoorOn(trainDate).forEach((a) => {
    const row = el('button', 'entry linkrow');
    row.appendChild(el('div', null, outdoorLabel(a.activityType)));
    row.appendChild(el('span', 'muted', outdoorSummary(a)));
    row.onclick = () => openReview(a.id);
    card.appendChild(row);
  });
  wrap.appendChild(card);

  // A run in progress stands in the place of the newest route; after Finish the
  // card is Last route again.
  liveCard = null;
  if (recording) {
    wrap.appendChild(buildLiveCard());
  } else if (last) {
    const lastCard = el('button', 'card linkcard');
    lastCard.appendChild(el('strong', 'cardtitle', t('Last route')));
    const canvas = keep || el('div', 'routebox');
    lastRouteBox = canvas;
    lastRouteKey = routeKey(last.route);
    lastCard.appendChild(canvas);
    const line = el('div', 'routeline');
    line.appendChild(el('span', null, outdoorLabel(last.activityType)));
    line.appendChild(el('span', 'muted', activityDate(last.startedAtEpochMs)));
    lastCard.appendChild(line);
    statGrid(lastCard, [
      [t('Distance'), LiftOutdoor.distanceText(last.distanceMeters, unit)],
      [t('Time'), LiftOutdoor.durationText(LiftOutdoor.durationMs(last))],
      [t('Pace'), outdoorPace(last)],
    ]);
    lastCard.onclick = () => openReview(last.id);
    wrap.appendChild(lastCard);
    // Drawn once every outdoor card is in: on a wide screen the cards share a
    // grid, and the route card is only full width until its neighbours arrive.
    // Measured any earlier, the map is drawn for a card twice its final width.
    drawRouteAfter = () => showRoute(canvas, last.route, 2);
  }

  const bestsCard = el('div', 'card');
  bestsCard.appendChild(el('strong', 'cardtitle', t('Personal bests')));
  const bests = LiftOutdoor.bests(outdoor);
  if (!bests.length) {
    bestsCard.appendChild(el('p', 'muted',
      t('Your last route and your best distance, time and pace show up here after your first run, walk or hike.')));
  }
  bests.forEach((b) => {
    bestsCard.appendChild(el('div', 'besthead', `${b.label} - ${b.count} ${b.count === 1 ? 'activity' : 'activities'}`));
    statGrid(bestsCard, [
      [t('Farthest'), b.longestDistanceMeters != null ? LiftOutdoor.distanceText(b.longestDistanceMeters, unit) : '—'],
      [t('Longest'), b.longestDurationMs != null ? LiftOutdoor.durationText(b.longestDurationMs) : '—'],
      [t('Fastest pace'), b.fastestPaceSecondsPerMeter != null ? LiftOutdoor.paceText(b.fastestPaceSecondsPerMeter, unit) : '—'],
    ]);
  });
  wrap.appendChild(bestsCard);

  if (drawRouteAfter) drawRouteAfter();
  // The live card is measured and filled once every card is in, like the map.
  if (recording) updateRecording();
}

/* The run in progress, as a card on Train. It reads LiftOutdoor.liveStats, the
 * same numbers the recording screen shows, and always offers Open and Finish:
 * the run is the card, the overlay is only one way to look at it. */
let liveCard = null;

function buildLiveCard() {
  const card = el('div', 'card');
  card.appendChild(el('strong', 'cardtitle', t('Recording \u00b7 {activity}', { activity: outdoorLabel(recording.activityType) })));
  const canvas = el('div', 'routebox');
  card.appendChild(canvas);

  const grid = el('div', 'stats');
  const cells = [t('Time'), t('Distance'), t('Pace')].map((label) => {
    const cell = el('div');
    cell.appendChild(el('div', 'muted small', label));
    const value = el('div', 'stat');
    cell.appendChild(value);
    grid.appendChild(cell);
    return value;
  });
  card.appendChild(grid);

  // Heart rate, when a device is connected and has spoken in the last ten
  // seconds; empty otherwise. Kept in the handle so the once-a-second update
  // can hide a number that has gone stale with nothing else changing.
  const extras = el('div', 'liveextras');
  card.appendChild(extras);

  const status = el('p', 'muted small');
  status.setAttribute('aria-live', 'polite');
  card.appendChild(status);

  const row = el('div', 'row');
  const open = el('button', 'ghost', t('Open'));
  open.onclick = openRecording;
  const finish = el('button', null, t('Finish'));
  finish.onclick = finishRecording;
  row.appendChild(open);
  row.appendChild(finish);
  card.appendChild(row);
  card.appendChild(el('p', 'muted small', t('LIFT records only while this page is on screen.')));

  liveCard = { canvas, time: cells[0], distance: cells[1], pace: cells[2], status, extras, open };
  return card;
}

/* ---- recording ---- */

let recording = load(KEY.recording, null);
let geoWatch = null;
let wakeLock = null;
// Cook mode's recipe and state, { recipeId, state }, while it is open, and
// null otherwise. Declared here, beside the screen hold that reads it, so it
// exists before any render.
let cookMode = null;
function cookModeOpen() { return cookMode !== null; }
let recordTimer = null;
let lastFixAt = 0;
let gpsProblem = '';

/* ---- heart rate ----
 * A Bluetooth device the person chooses (heart-rate.js). Web Bluetooth opens
 * its chooser only from a tap, so the only thing here that asks is the
 * "Connect heart rate" button on the recording screen: nothing connects on load
 * or on a reload, and a reload mid-run drops the connection for good (the card
 * shows no number until the person taps again).
 *
 * One source a run: a device that drops is reconnected by heart-rate.js, the
 * same device, and a tap after it gives up goes back to that device -- never to
 * a chooser. The readings live in memory only; a run keeps their average, their
 * max and the device's name, and never a reading a second. Tracked and shown,
 * never targeted. */
let hr = null;          // { handle, name, state, readings, last } while a device is in use
let hrMessage = '';     // why the last attempt did not connect, when it did not
let hrAsked = null;     // the attempt hrMessage would describe; cleared when a run lets go

const heartRateOff = () => LiftHeartRate.setting(localStorage) === 'off';
const heartRateOffered = () => !!recording && LiftHeartRate.available() && !heartRateOff();

function heartRateStatus() {
  if (hr && hr.state === 'reconnecting') return t('Reconnecting heart rate\u2026');
  if (hr && hr.state === 'lost') return t('Heart rate disconnected.');
  return hr ? '' : hrMessage;
}

/* The number, and under it, small, where it came from. Device names come from
 * the device, so they go in as text and are cut short by the stylesheet, never
 * by slicing the data. Empty while there is no fresh reading. */
function drawHeartRate(slot) {
  slot.innerHTML = '';
  const bpm = hr && hr.last ? LiftHeartRate.shown(hr.last, Date.now()) : null;
  if (bpm == null) return;
  slot.appendChild(el('div', 'stat', `${bpm} bpm`));
  slot.appendChild(el('div', 'muted small hrsource', t('from {device}', { device: hr.name || LiftHeartRate.UNNAMED })));
}

/* Called every second with the rest of the live numbers, so a stale number
 * goes away by itself, on the card and on the recording screen alike. */
function refreshHeartRate() {
  drawHeartRate($('#rec-hr'));
  if (liveCard && liveCard.extras && liveCard.extras.isConnected) drawHeartRate(liveCard.extras);
  const offered = heartRateOffered() && (!hr || hr.state === 'lost');
  $('#rec-hr-connect').classList[offered ? 'remove' : 'add']('hidden');
  $('#rec-hr-status').textContent = heartRateStatus();
}

function connectHeartRate() {
  if (!heartRateOffered()) return;
  if (hr) {
    // It dropped and gave up: the same device again, never another.
    if (hr.state === 'lost' && hr.handle) hr.handle.retry();
    return;
  }
  const mine = { handle: null, name: '', state: 'connecting', readings: [], last: null };
  hr = mine;
  hrMessage = '';
  refreshHeartRate();
  // requestDevice is called inside this tap, as the browser requires.
  LiftHeartRate.connect((bpm) => {
    if (hr !== mine) return;
    mine.readings.push(bpm);
    mine.last = { bpm, at: Date.now() };
    refreshHeartRate();
  }, {
    onState: (state) => {
      if (hr !== mine) return;
      mine.state = state;
      refreshHeartRate();
    },
  }).then((handle) => {
    if (hr !== mine) { handle.disconnect(); return; }   // finished, discarded or switched off meanwhile
    mine.handle = handle;
    mine.name = handle.name;
    mine.state = 'connected';
    refreshHeartRate();
  }, (error) => {
    if (hr !== mine) return;
    hr = null;
    hrAsked = mine;
    refreshHeartRate();
    // Closing the chooser is an answer, not an error. Chrome reports a radio
    // that is off with the same NotFoundError, so that one is told apart.
    LiftHeartRate.refusal(error).then((why) => {
      if (hrAsked !== mine || hr) return;   // another tap, Finish or Discard meanwhile
      if (why === 'off') hrMessage = LiftHeartRate.BLUETOOTH_OFF;
      else if (why === 'failed') hrMessage = t("Couldn't connect to that device.");
      refreshHeartRate();
    });
  });
}
$('#rec-hr-connect').onclick = connectHeartRate;

/* Lets go of the device and forgets the readings. Finish and Discard only;
 * Back to LIFT keeps the run, so it keeps this. */
function stopHeartRate() {
  const old = hr;
  hr = null;
  hrAsked = null;
  hrMessage = '';
  if (old && old.handle) old.handle.disconnect();
  refreshHeartRate();   // no number left on a screen that is about to be reused
}

/* What the run keeps: the average, the max and the device's name, or nothing. */
function heartRateOfRun() {
  const rate = hr ? LiftHeartRate.summary(hr.readings) : null;
  return rate ? { averageBpm: rate.averageBpm, maxBpm: rate.maxBpm, heartRateSource: hr.name || LiftHeartRate.UNNAMED } : null;
}

/* Home -> Heart rate: Automatic or Off. No device list on the web: the browser
 * asks the person to choose a device each time. Off lets go of a device that
 * is connected and keeps nothing of the run's readings. */
function renderHeartRateSettings() {
  chips($('#heart-rate-mode'),
    [{ label: t('Automatic'), v: 'automatic' }, { label: t('Off'), v: 'off' }],
    (i) => i.v === LiftHeartRate.setting(localStorage),
    (i) => {
      LiftHeartRate.setSetting(i.v, localStorage);
      if (i.v === 'off') stopHeartRate();
      renderHeartRateSettings();
      if (recording) refreshHeartRate();
    });
}

async function holdScreenOn() {
  try {
    if (navigator.wakeLock && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) {
    // Low battery mode or an old browser. The warning on screen still applies.
  }
}

/* Whether anything wants the screen held: a recording, a live session, or
 * Cook mode open. One lock serves all three and is let go only when none of
 * them wants it, so closing Cook mode between sets never lets a live session's
 * screen sleep, and the session ending never drops Cook mode's. */
function wantsScreen({ recording: rec, live, cooking }) {
  return !!(rec || live || cooking);
}

const screenWanted = () => wantsScreen({ recording, live: liveHoldsScreen(), cooking: cookModeOpen() });

document.addEventListener('visibilitychange', () => {
  // A wake lock is released whenever the page is hidden; take it back.
  if (screenWanted() && document.visibilityState === 'visible') holdScreenOn();
});

/* The screen stays on during a live session too (Keep the screen on, in
 * Training settings, on by default), and stops holding eight hours after the
 * session started, ended or not -- LiftLiveSession.holdsScreenOn, LIFT iOS's
 * LiveSessionScreen. A screen held awake never hides the page, so nothing else
 * would ask again: the cutoff is waited for. One lock serves both a recording
 * and a session, and is let go only when neither wants it. */
let screenCutoff = null;

function liveHoldsScreen() {
  return !!liveSession && LiftLiveSession.holdsScreenOn([liveSession.startedAt],
    LiftLiveSession.screenEnabled(localStorage), Date.now());
}

function syncScreenHold() {
  clearTimeout(screenCutoff);
  screenCutoff = null;
  if (screenWanted()) {
    holdScreenOn();
  } else if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  const cutoff = liveSession ? LiftLiveSession.nextCutoff([liveSession.startedAt], Date.now()) : null;
  if (cutoff != null) screenCutoff = setTimeout(syncScreenHold, Math.min(cutoff - Date.now() + 50, 2 ** 31 - 1));
}

/* A run ends only on Finish or Discard. Closing the screen (Back to LIFT),
 * switching tabs, going to light or dark, none of those touch the watch, the
 * timer or the wake lock: the run is the card on Train. */
function startRecording(type) {
  if (recording) return false;   // one run at a time
  recording = { id: uid(), activityType: type, startedAtEpochMs: Date.now(), route: [] };
  save(KEY.recording, recording);
  beginWatching();
  renderOutdoor();
  showRecording();
  return true;
}

/* Starts reading GPS and ticking, once. Idempotent: reopening the screen or
 * resuming after a reload never makes a second tracker. */
function beginWatching() {
  holdScreenOn();
  if (geoWatch === null && navigator.geolocation) {
    gpsProblem = '';
    lastFixAt = 0;
    geoWatch = navigator.geolocation.watchPosition(onFix, onFixError,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  if (recordTimer === null) recordTimer = setInterval(updateRecording, 1000);
}

/* The recording and review screens cover the app. Marked aria-modal and with
 * the page behind them made inert, a keyboard or screen reader can no longer
 * wander off behind a run that is being recorded; focus goes to the screen's
 * title on the way in and back to whatever opened it on the way out. Escape
 * closes the review. It does not end a recording: that is Finish or Discard,
 * on purpose. */
const modalOpener = new Map();

function setPageInert(on) {
  ['header', '#tabs', 'main'].forEach((sel) => {
    const node = $(sel);
    if (node) node.inert = on;
  });
}

function openModal(dialog, title) {
  if (dialog.classList.contains('hidden')) {
    const from = document.activeElement;
    modalOpener.set(dialog, from && from !== document.body ? from : null);
  }
  dialog.classList.remove('hidden');
  setPageInert(true);
  title.focus({ preventScroll: true });
}

function closeModal(dialog) {
  dialog.classList.add('hidden');
  if (!document.querySelector('.overlay:not(.hidden)')) setPageInert(false);
  const back = modalOpener.get(dialog);
  modalOpener.delete(dialog);
  if (back && back.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !$('#review').classList.contains('hidden')) {
    ev.preventDefault();
    $('#review-close').click();
  }
});

function showRecording() {
  $('#rec-title').textContent = outdoorLabel(recording.activityType);
  openModal($('#recording'), $('#rec-title'));
  $('#rec-finish').textContent = t('Finish {activity}', { activity: outdoorLabel(recording.activityType).toLowerCase() });
  $('#rec-canvas').liveLen = null;
  updateRecording();
}

function openRecording() {
  if (recording) showRecording();
}

/* Back to LIFT. Hides the screen and nothing else. */
function closeRecording() {
  closeModal($('#recording'));
  renderOutdoor();
  // closeModal returns focus to the opener, but the re-render just replaced it; the card's Open
  // button is its successor, so focus does not fall to the page body.
  const open = liveCard && liveCard.open;
  if (open && open.isConnected && open.offsetParent !== null) open.focus({ preventScroll: true });
}
$('#rec-close').onclick = closeRecording;

function onFix(position) {
  if (!recording) return;
  lastFixAt = Date.now();
  gpsProblem = position.coords.accuracy > LiftOutdoor.MAX_ACCURACY_METERS
    ? t('Weak GPS signal ({n} m). Waiting for a better fix.', { n: Math.round(position.coords.accuracy) }) : '';
  const route = recording.route;
  const point = LiftOutdoor.acceptFix(route[route.length - 1] || null, position.coords,
    position.timestamp || Date.now(), recording.startedAtEpochMs);
  if (point) {
    route.push(point);
    save(KEY.recording, recording);
  }
  updateRecording();
}

function onFixError(error) {
  gpsProblem = error.code === 1
    ? t('Location is turned off for this site. Allow it in your browser settings to record a route.')
    : t('Looking for GPS\u2026');
  updateRecording();
}

/* What the status line says, apart from the route view's own "waiting" text. */
function recordingProblem() {
  if (gpsProblem) return gpsProblem;
  if (lastFixAt && Date.now() - lastFixAt > 20000) return t('No GPS update for a while. Keep LIFT open on screen.');
  return '';
}

/* Draws the live route when it has changed, and only in a box that is on
 * screen at a width: over downloaded streets when they cover it, else the
 * plain line (showRoute). */
function drawLive(box, aspect) {
  if (!box || !box.isConnected) return;
  if (!box.clientWidth && !(box.parentElement && box.parentElement.clientWidth)) return;
  if (box.liveLen === recording.route.length && routeViews.has(box)) return;
  box.liveLen = recording.route.length;
  showRoute(box, recording.route, aspect, LiftOutdoor.WAITING_FOR_GPS);
}

function updateRecording() {
  if (!recording) return;
  const stats = LiftOutdoor.liveStats(recording.route, recording.startedAtEpochMs, Date.now());
  const unit = distanceUnit();
  const time = LiftOutdoor.durationText(stats.elapsedMs);
  const distance = LiftOutdoor.distanceText(stats.distanceMeters, unit);
  const pace = stats.paceSecondsPerMeter != null ? LiftOutdoor.paceText(stats.paceSecondsPerMeter, unit) : '\u2014';
  const problem = recordingProblem();

  $('#rec-time').textContent = time;
  $('#rec-distance').textContent = distance;
  $('#rec-pace').textContent = pace;
  $('#rec-status').textContent = problem || (recording.route.length ? '' : LiftOutdoor.WAITING_FOR_GPS);
  if (!$('#recording').classList.contains('hidden')) drawLive($('#rec-canvas'), 1);

  if (liveCard && liveCard.time.isConnected) {
    liveCard.time.textContent = time;
    liveCard.distance.textContent = distance;
    liveCard.pace.textContent = pace;
    liveCard.status.textContent = problem;
    drawLive(liveCard.canvas, 2);
  }
  refreshHeartRate();
}

/* Called by Finish and Discard, and nothing else. */
function stopWatching() {
  if (geoWatch !== null && navigator.geolocation) navigator.geolocation.clearWatch(geoWatch);
  geoWatch = null;
  clearInterval(recordTimer);
  recordTimer = null;
  stopHeartRate();
  // Let go of the screen, unless a live session still wants it.
  syncScreenHold();
  dropRoute($('#rec-canvas'));
  closeModal($('#recording'));
}

/* A write that says whether it landed. save() alerts and carries on, which
 * would lose a run: Finish must keep recording when the activity cannot be
 * stored. */
function saveChecked(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

/* Finish, from the screen or the card. Saves once: with nothing recording it
 * does nothing, so a second tap is silently ignored. */
function finishRecording() {
  if (!recording) return null;
  const route = recording.route;
  if (route.length < 2 && !confirm(t('No route was recorded. Save the time anyway?'))) return null;
  const activity = {
    id: recording.id,
    activityType: recording.activityType,
    startedAtEpochMs: recording.startedAtEpochMs,
    endedAtEpochMs: Date.now(),
    distanceMeters: Math.round(LiftOutdoor.totalDistanceMeters(route) * 10) / 10,
    elevationGainMeters: Math.round(LiftOutdoor.elevationGainMeters(route) * 10) / 10,
    route,
    ...heartRateOfRun(),
  };
  if (!saveChecked(KEY.outdoor, outdoor.concat([activity]))) {
    alert(t('Could not save this {activity}. It is still recording and the route so far is kept. Try Finish again.', { activity: outdoorLabel(recording.activityType).toLowerCase() }));
    return null;
  }
  outdoor.push(activity);
  recording = null;
  localStorage.removeItem(KEY.recording);
  stopWatching();
  trainDate = dateKey(new Date(activity.startedAtEpochMs));
  render();
  openReview(activity.id);
  return activity;
}
$('#rec-finish').onclick = finishRecording;

$('#rec-discard').onclick = () => {
  if (!recording || !confirm(t('Discard this recording? The route so far is lost.'))) return;
  recording = null;
  localStorage.removeItem(KEY.recording);
  stopWatching();
  render();
};

/* ---- reviewing one ---- */

let reviewingId = null;

function openReview(id) {
  const a = outdoor.find((x) => x.id === id);
  if (!a) return;
  reviewingId = id;
  const unit = distanceUnit();
  $('#review-title').textContent = outdoorLabel(a.activityType);
  openModal($('#review'), $('#review-title'));
  $('#review-date').textContent = new Date(a.startedAtEpochMs).toLocaleString((typeof LiftI18n === 'undefined' ? undefined : LiftI18n.dateLocale()),
    { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const stats = $('#review-stats');
  stats.innerHTML = '';
  const climb = unit === 'kilometers'
    ? `${Math.round(a.elevationGainMeters || 0)} m` : `${Math.round((a.elevationGainMeters || 0) * 3.28084)} ft`;
  statGrid(stats, [
    [t('Distance'), LiftOutdoor.distanceText(a.distanceMeters, unit)],
    [t('Time'), LiftOutdoor.durationText(LiftOutdoor.durationMs(a))],
    [t('Pace'), outdoorPace(a)],
  ]);
  statGrid(stats, [[t('Climb'), climb], [t('GPS points'), String((a.route || []).length)], ['', '']]);
  const rateLine = LiftHeartRate.line(a.averageBpm, a.maxBpm);
  if (rateLine) {
    const rate = el('div');
    rate.appendChild(el('div', 'stat', rateLine));
    if (a.heartRateSource) rate.appendChild(el('div', 'muted small hrsource', t('from {device}', { device: a.heartRateSource })));
    stats.appendChild(rate);
  }
  window.scrollTo(0, 0);
  showRoute($('#review-canvas'), a.route, 1);
}

$('#review-close').onclick = () => { reviewingId = null; dropRoute($('#review-canvas')); closeModal($('#review')); };
$('#review-delete').onclick = () => {
  const a = outdoor.find((x) => x.id === reviewingId);
  if (!a || !confirm(t("Delete this {activity}? It can't be undone.", { activity: outdoorLabel(a.activityType).toLowerCase() }))) return;
  outdoor = outdoor.filter((x) => x.id !== reviewingId);
  save(KEY.outdoor, outdoor);
  reviewingId = null;
  dropRoute($('#review-canvas'));
  closeModal($('#review'));
  render();
};

// A recording survives a reload: pick it back up, and keep adding to the route.
// It comes back as the card on Train, not the overlay: nobody asked for a
// screen over whatever tab they reloaded on.
if (recording && recording.id && Array.isArray(recording.route)) {
  beginWatching();
  renderOutdoor();
} else {
  recording = null;
}

LiftAppearance.onChange(() => {
  if (recording) {
    $('#rec-canvas').liveLen = null;
    if (liveCard) liveCard.canvas.liveLen = null;
    updateRecording();
  }
  if (reviewingId) openReview(reviewingId);
});

/* ---------------- send to coach ---------------- */

/* Builds the link documented in /coach/SHARE-FORMAT.md and hands it to the
 * phone's email app, already addressed and written. There is no upload: the
 * whole log rides in the fragment, which browsers never send to a server.
 *
 * The Android and iOS versions of LIFT produce byte-identical links. Any
 * change here is a change in three other places too. */

const COACH_URL = 'https://www.dugcanlift.com/coach/';

const WINDOWS = [
  { label: t('4 weeks'), weeks: 4 },
  { label: t('8 weeks'), weeks: 8 },
  { label: t('12 weeks'), weeks: 12 },
  { label: t('6 months'), weeks: 26 },
];

function clientId() {
  if (!coach.id) {
    coach.id = uid();
    save(KEY.coach, coach);
  }
  return coach.id;
}

const toBase64Url = (bytes) => {
  let binary = '';
  // Chunked because a spread of 30,000 arguments blows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function deflateRaw(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return null;   // caller sends plain
  const stream = new Blob([bytes]).stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The compact payload. Keys are short because every byte is email body. */
function buildPayload(weeks, itemised) {
  const span = weeks * 7;
  const start = shiftDate(todayKey(), -(span - 1));
  const keys = lastNDays(span);

  const exerciseDict = [];
  const foodDict = [];
  const indexIn = (dict, value) => {
    const at = dict.indexOf(value);
    return at >= 0 ? at : dict.push(value) - 1;
  };

  const days = [];
  const tapeNow = LiftTape.load(localStorage);
  keys.forEach((key, offset) => {
    const day = { k: offset };
    let any = false;

    const sessions = sessionsFor(key);
    const exercises = sessions.flatMap((s) => s.exercises || []);
    if (exercises.length) {
      any = true;
      const named = sessions.map((s) => s.name).filter(Boolean);
      if (named.length) day.n = named[0];
      day.fo = settings.focus;
      day.w = exercises.map((ex) => {
        const index = indexIn(exerciseDict, `${(ex.name || '').trim()}|${(ex.equipment || '').trim()}`);
        /* Trailing nulls trimmed, so an ordinary set is still `[185, 5]`.
         * `flags` carries the side in bits 1-2 and a warmup in bit 0 -- the
         * warmup coming from a set restored off a phone, which this build has
         * no way to record itself and used to drop on the way out. See
         * sides.js, and SHARE-FORMAT.md. */
        const sets = (ex.sets || []).map((set) => LiftSides.encodeSet(set));
        return [index, sets];
      });
    }

    const entries = entriesFor(key);
    if (entries.length) {
      any = true;
      if (itemised) {
        day.f = entries.map((e) => [
          indexIn(foodDict, e.name || ''), e.servings || 1,
          e.calories || 0, e.proteinG || 0, e.fatG || 0, e.carbsG || 0, e.fiberG || 0,
          MEALS.indexOf(mealOf(e)),
        ]);
        // One per f entry, same order; absent when no food recorded any.
        const fe = LiftNutrients.itemRows(entries);
        if (fe) day.fe = fe;
      } else {
        const tot = totals(entries);
        day.ft = [tot.calories, tot.proteinG, tot.fatG, tot.carbsG, tot.fiberG];
      }
      // Saturated fat, sugar and sodium totals with their coverage counts, sent
      // with itemised days too so a coach never has to add them up.
      const fx = LiftNutrients.dayTotals(entries);
      if (fx) day.fx = fx;
    }

    // Runs, walks and hikes that day, as SHARE-FORMAT.md "Outdoor" spells them.
    const activities = LiftOutdoor.shareDay(outdoorOn(key));
    if (activities.length) { day.o = activities; any = true; }

    if (steps[key] != null) { day.st = steps[key]; any = true; }
    if (weights[key] != null) { day.bw = weights[key]; any = true; }
    // Tape measurements, wire code -> inches (tape.js). A day holding only
    // `tm` is still a day.
    const tm = LiftTape.shareDay(tapeNow, key);
    if (tm) { day.tm = tm; any = true; }

    if (any) days.push(day);
  });

  const payload = {
    v: 1,
    c: {
      i: clientId(),
      n: coach.you || 'A LIFT user',
      u: 'lb',
      p: 'web',
    },
    r: start,
    t: todayKey(),
    z: Math.floor(Date.now() / 1000),
    x: exerciseDict,
    d: days,
  };
  if (profile) {
    if (profile.sex) payload.c.s = profile.sex;
    if (profile.age) payload.c.a = profile.age;
    if (profile.heightIn) payload.c.h = profile.heightIn;
  }
  if (goal) {
    payload.g = { c: goal.calories, p: goal.proteinG, f: goal.fatG, cb: goal.carbsG, fb: goal.fiberG };
  }
  if (foodDict.length) payload.fd = foodDict;
  // Bests are all-time, not the window. The route goes only when asked for,
  // trimmed so it never shows where someone starts and finishes.
  const bestsOut = LiftOutdoor.shareBests(outdoor);
  if (bestsOut) payload.ob = bestsOut;
  if (coach.route) {
    const route = LiftOutdoor.shareLastRoute(outdoor);
    if (route) payload.lr = route;
  }
  return payload;
}

async function buildLink(weeks, itemised) {
  const json = JSON.stringify(buildPayload(weeks, itemised));
  const packed = await deflateRaw(json);
  const fragment = packed
    ? '1z' + toBase64Url(packed)
    : '1u' + toBase64Url(new TextEncoder().encode(json));
  return COACH_URL + '#' + fragment;
}

/** The part the coach reads without tapping anything. */
function weekSummary() {
  const week = lastNDays(7);
  let sessions = 0, sets = 0, volume = 0, kcal = 0, protein = 0, logged = 0;

  week.forEach((key) => {
    const daySessions = sessionsFor(key);
    if (daySessions.some((s) => (s.exercises || []).length)) sessions++;
    daySessions.forEach((s) => { sets += sessionSets(s); volume += sessionVolume(s); });
    const entries = entriesFor(key);
    if (entries.length) {
      const tot = totals(entries);
      kcal += tot.calories;
      protein += tot.proteinG;
      logged++;
    }
  });

  const lines = [
    t('Last 7 days'),
    t('Training   {sessions} · {sets} sets', { sessions: tn('{count} session', '{count} sessions', sessions), sets })
      + (volume ? ` · ${Math.round(volume).toLocaleString()} lb` : ''),
  ];
  if (logged) {
    const avgKcal = Math.round(kcal / logged);
    const avgProtein = Math.round(protein / logged);
    lines.push(t('Fuel       {kcal} kcal · {protein} g protein', { kcal: avgKcal.toLocaleString(), protein: avgProtein })
      + (goal ? t('  (goal {kcal} · {protein})', { kcal: goal.calories.toLocaleString(), protein: goal.proteinG }) : '')
      + tn('  over {count} logged day', '  over {count} logged days', logged));
  } else {
    lines.push(t('Fuel       nothing logged this week'));
  }

  const dates = Object.keys(weights).sort();
  if (dates.length) {
    const latest = dates[dates.length - 1];
    lines.push(t('Weight     {weight} lb on {day}', { weight: weights[latest], day: shortLabel(latest) }));
  }
  return lines.join('\n');
}

async function sendToCoach() {
  const button = $('#coach-send');
  button.disabled = true;
  button.textContent = t('Preparing…');
  try {
    const link = await buildLink(coach.weeks, coach.itemised);
    const name = coach.you || t('your client');
    const subject = t('LIFT log from {name} — {day}', { name, day: shortLabel(todayKey()) });
    const body = [
      t('Open the log:'),
      link,
      ``,
      weekSummary(),
      ``,
      t('Covers the last {n} weeks. Sent from LIFT.', { n: coach.weeks }),
    ].join('\n');

    // mailto is plain text by definition, so the link stands on its own line
    // where every mail client on earth will turn it into something tappable.
    location.href = `mailto:${encodeURIComponent(coach.email)}`
      + `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  } catch (e) {
    alert(t('Could not build the link: {error}', { error: e.message }));
  } finally {
    button.disabled = false;
    button.textContent = t('Send to Coach');
  }
}

let sizeTimer = null;

function updateLinkSize() {
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(async () => {
    const note = $('#coach-size');
    if (!note) return;
    try {
      const link = await buildLink(coach.weeks, coach.itemised);
      const kb = link.length / 1024;
      note.textContent = t('About {kb} KB of email.', { kb: kb.toFixed(1) })
        + (kb > 16 ? t(' That is long enough that some mail apps will break it — send a shorter window.') : '');
      note.style.color = kb > 16 ? 'var(--accent-text)' : '';
    } catch (e) {
      note.textContent = '';
    }
  }, 60);
}

function renderCoach() {
  const setup = $('#coach-setup');
  const ready = $('#coach-ready');
  const configured = !!coach.email;

  setup.classList.toggle('hidden', configured);
  ready.classList.toggle('hidden', !configured);
  if (!configured) {
    $('#coach-you').value = coach.you || '';
    $('#coach-email').value = coach.email || '';
    return;
  }

  const to = $('#coach-to');
  to.innerHTML = '';
  to.appendChild(el('p', 'muted',
    (coach.you ? t('Goes to {email}, from {name}. ', { email: coach.email, name: coach.you }) : t('Goes to {email}. ', { email: coach.email }))
    + t('Your email app opens with it all written — you just hit send.')));

  chips($('#coach-window'), WINDOWS,
    (i) => coach.weeks === i.weeks,
    (i) => { coach.weeks = i.weeks; save(KEY.coach, coach); renderCoach(); });

  chips($('#coach-detail'),
    [{ label: t('Daily totals'), v: false }, { label: t('Every food logged'), v: true }],
    (i) => coach.itemised === i.v,
    (i) => { coach.itemised = i.v; save(KEY.coach, coach); renderCoach(); });

  chips($('#coach-route'),
    [{ label: t("Don't send"), v: false }, { label: t('Send, trimmed'), v: true }],
    (i) => !!coach.route === i.v,
    (i) => { coach.route = i.v; save(KEY.coach, coach); renderCoach(); });

  updateLinkSize();
}

$('#coach-save').onclick = () => {
  const email = $('#coach-email').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    alert(t("That doesn't look like an email address."));
    return;
  }
  coach.email = email;
  coach.you = $('#coach-you').value.trim();
  clientId();
  save(KEY.coach, coach);
  renderCoach();
};

$('#coach-change').onclick = () => {
  $('#coach-setup').classList.remove('hidden');
  $('#coach-ready').classList.add('hidden');
  $('#coach-you').value = coach.you || '';
  $('#coach-email').value = coach.email || '';
};

$('#coach-send').onclick = sendToCoach;

/* ---------------- boot ---------------- */

function render() {
  // The week card prints logged and asked sets as "@8", or "RIR 2" (effort.js).
  LiftPlanLog.setEffortScale(effortScale());
  if (currentTab === 'home') renderHome();
  else if (currentTab === 'calc') renderCalc();
  else if (currentTab === 'food') renderFood();
  else if (currentTab === 'cook') renderCook();
  else if (currentTab === 'train') renderTrain();
  else if (currentTab === 'road') renderRoad();
  renderRestBanner();
}

/* ---------------- backup ---------------- */

/* Everything lives in this browser, so a file the user keeps is the only thing
 * between a cleared cache and a lost training history. It is also how a log
 * moves to a new phone, which matters more here than in most apps: there is no
 * account to log back into.
 *
 * Restoring is deliberately additive. It fills gaps and never overwrites
 * something already on the device, so pulling last month's file onto a working
 * phone cannot cost you today's session. The price is that a restore can't undo
 * a deletion — which is the right way round.
 *
 * Keeping the client id means a coach sees the same person after a restore
 * rather than a second one appearing in their roster. */

/* What goes in a backup, and the merge rules, live in backup.js so node can
 * test them. See coach/BACKUP-FORMAT.md. */

function saveBackup() {
  const stored = {};
  LiftBackup.STORED.forEach((k) => { stored[k] = load(KEY[k], null); });
  // Routes are compact in storage and spelled out in the file, in LIFT for
  // Android's field names. See outdoor.js.
  stored.outdoor = outdoor.map(LiftOutdoor.toBackup);
  // Set types, as BACKUP-FORMAT spells them: `group` on an exercise in a
  // superset or circuit, a positive integer, and `kind: "drop" | "restPause"`
  // on a set, each omitted otherwise and never on a first set, and a routine
  // exercise's `setKinds` by set position, omitted when all straight. Normalised on
  // the way out so a file never carries a spelling this app would not read
  // back. See set-types.js.
  LiftSetTypes.normaliseRecords(stored.routines);
  LiftSetTypes.normaliseRecords(stored.workouts);
  // A warm-up is `isWarmup: true` (BACKUP-FORMAT's common shape), and tape
  // measurements are `tape`, left out when there are none. backup.js 6 and 7.
  stored.workouts = LiftBackup.workoutsOut(stored.workouts);
  stored.tape = LiftTape.backupOut(LiftTape.load(localStorage));
  // The shopping list's added items and notes, each left out when empty.
  // Ticks are never written. See backup.js, rule 5.
  stored.shoppingItems = LiftBackup.shoppingItemsOut(shoppingItems);
  // A drink's volume, `amountMl`, only where the format allows it. backup.js 9.
  if (Array.isArray(stored.food)) stored.food = LiftBackup.foodAmountMl(stored.food);
  stored.shoppingNotes = LiftBackup.shoppingNotesOut(shoppingNotes);
  // Foods remembered against barcodes, left out when there are none.
  stored.rememberedBarcodes = rememberedBarcodes;
  // Sections a newer client wrote that this build does not store go back out
  // as they came in -- the same promise `ext` makes, for the same reason.
  const data = LiftBackup.buildData(stored, load(KEY.unknownData, {}));
  const out = { v: 1, app: 'lift', saved: todayKey(), data };
  // Hand back whatever another platform recorded that this one has no field
  // for. Dropping it would mean a phone's backup came through here and lost
  // its warmup flags on the way out. See coach/BACKUP-FORMAT.md.
  const ext = load(KEY.ext, null);
  if (ext && Object.keys(ext).length) out.ext = ext;
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lift-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  renderBackupNote();
}

function loadBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const incoming = parsed && parsed.data;
      if (!incoming || parsed.app !== 'lift') throw new Error('not a LIFT backup');

      // Case-insensitive now: an exact comparison duplicated every food entry
      // and workout on a round trip through an iPhone, which writes ids in
      // upper case. The rule and its tests are in backup.js.
      const addMissing = LiftBackup.addMissing;
      const fillGaps = (current, arriving) => {
        Object.entries(arriving || {}).forEach(([k, v]) => {
          if (current[k] == null) current[k] = v;
        });
      };

      // An older iPhone wrote its typed amount as `servings`. See backup.js,
      // rule 8: this also marks `parsed.ext`, so it runs before that is kept.
      const arrivingFood = LiftBackup.foodAmountMl(LiftBackup.foodFromIos(
        LiftBackup.foodWithIosDetails((incoming.food || []).filter(Boolean), parsed.ext), food, parsed.ext));

      // Keep the parts of the file this app cannot read, so saving again
      // returns them intact rather than quietly dropping them.
      if (parsed.ext && Object.keys(parsed.ext).length) save(KEY.ext, parsed.ext);
      const unknown = LiftBackup.unknownSections(incoming);
      if (Object.keys(unknown).length) {
        save(KEY.unknownData, { ...load(KEY.unknownData, {}), ...unknown });
      }

      // Ingredient lines are reparsed rather than trusted: rawText is the
      // contract, and every client runs the same parser. Only the fields the
      // parser does not own are carried from the file -- spreading the whole
      // ingredient under the parse would keep the file's cached quantity for
      // exactly the lines that do not parse.
      // Older iPhone files carry sugar and sodium only under ext.ios. See
      // backup.js, rule 4.
      const arrivingRecipes = LiftBackup.recipesWithIosDetails(
        (incoming.recipes || []).filter(Boolean), parsed.ext).map((r) => ({
        ...r,
        ingredients: (r.ingredients || []).map((i) => {
          const raw = typeof i === 'string' ? i : (i && i.rawText) || '';
          const extra = {};
          if (i && typeof i === 'object') {
            if (i.optional != null) extra.optional = i.optional;
            if (i.note != null) extra.note = i.note;
          }
          return { ...extra, ...parseIngredient(raw) };
        }),
        steps: r.steps || [],
        // Read leniently (not an array is none, non-strings dropped, then the
        // tag rule), and no key at all when that leaves none.
        ...LiftBackup.tagsField(r.tags, LiftRecipeTags),
      })).map((r) => {
        if (r.tags === undefined) delete r.tags;
        return r;
      });

      // Set types are read leniently: a `group` that is not a positive
      // integer is not grouped, a `kind` that is not "drop" or "restPause" is
      // straight, and a group of one is none. A file written before them has
      // neither field and restores exactly as it did. See set-types.js.
      LiftSetTypes.normaliseRecords(incoming.routines);
      LiftSetTypes.normaliseRecords(incoming.workouts);
      // Warm-ups from `isWarmup`, or from ext.ios where an iPhone kept them.
      LiftBackup.workoutsIn(incoming.workouts, parsed.ext);
      // Tape by day and site, this device's reading winning.
      const tapeHere = LiftTape.load(localStorage);
      const tapeAdded = LiftTape.mergeBackup(tapeHere, incoming.tape);
      if (tapeAdded) LiftTape.save(tapeHere, localStorage);
      // A recipe already here keeps its tags and gains the file's it lacks,
      // ignoring case; nothing is removed. Before addMissing, which skips it.
      LiftBackup.mergeRecipeTags(recipes, arrivingRecipes, LiftRecipeTags);
      // By barcode, the newest correction winning (remembered.js).
      const rememberedBefore = rememberedBarcodes.length;
      rememberedBarcodes = LiftRemembered.merge(rememberedBarcodes, LiftRemembered.rows(incoming.rememberedBarcodes));
      const added = (rememberedBarcodes.length - rememberedBefore)
        + addMissing(food, arrivingFood) + addMissing(workouts, incoming.workouts)
        + addMissing(recipes, arrivingRecipes)
        // After recipes, so a meal whose recipe came in this same file keeps it.
        + LiftBackup.addMissingPlan(plan, incoming.plan, recipes)
        + addMissing(routines, (incoming.routines || []).filter((r) => r && Array.isArray(r.exercises)))
        + addMissing(outdoor, (incoming.outdoor || []).map(LiftOutdoor.fromBackup).filter(Boolean))
        // Items by id and notes by key, this device's copy winning; junk is
        // skipped. A file written before the list held anything has neither.
        + LiftBackup.mergeShoppingItems(shoppingItems, incoming.shoppingItems, Date.now())
        + LiftBackup.mergeShoppingNotes(shoppingNotes, incoming.shoppingNotes)
        + tapeAdded;
      fillGaps(steps, incoming.steps);
      fillGaps(weights, incoming.weights);
      if (!goal && incoming.goal) goal = incoming.goal;
      if (!profile && incoming.profile) profile = incoming.profile;
      if (!coach.email && incoming.coach) coach = incoming.coach;
      if (!settings.focus && incoming.settings) settings = incoming.settings;

      save(KEY.food, food);
      save(KEY.workouts, workouts);
      save(KEY.steps, steps);
      save(KEY.weights, weights);
      save(KEY.goal, goal);
      save(KEY.profile, profile);
      save(KEY.coach, coach);
      save(KEY.settings, settings);
      save(KEY.recipes, recipes);
      save(KEY.plan, plan);
      save(KEY.routines, routines);
      save(KEY.outdoor, outdoor);
      save(KEY.shoppingItems, shoppingItems);
      save(KEY.shoppingNotes, shoppingNotes);
      save(KEY.rememberedBarcodes, rememberedBarcodes);

      render();
      alert(added
        ? tn("Restored. Added {count} entry this device didn't already have.", "Restored. Added {count} entries this device didn't already have.", added)
        : t('Restored. This device already had everything in that file.'));
    } catch (e) {
      alert(t("That file isn't a LIFT backup."));
    }
  };
  reader.onerror = () => alert(t('Could not read that file.'));
  reader.readAsText(file);
}

function renderBackupNote() {
  const days = new Set([...food.map((e) => e.date), ...workouts.map((w) => w.date)]).size;
  $('#backup-note').textContent = days
    ? tn('{count} day logged on this device.', '{count} days logged on this device.', days)
    : t('Nothing logged yet.');
}

$('#backup-save').onclick = saveBackup;
$('#backup-load').onclick = () => $('#backup-file').click();
$('#backup-file').onchange = (e) => {
  if (e.target.files[0]) loadBackup(e.target.files[0]);
  e.target.value = '';
};


/* ---------------- training as CSV ----------------
 *
 * In from Strong, Hevy or FitNotes, out as LIFT's own one-row-per-set file:
 * LIFT iOS's Settings -> Your data, in the same words (lift-ios #63). The
 * rules are workout-csv.js. Nothing is sent anywhere: an import is a file read
 * here, and an export is a file built here and handed to the browser to save. */

let csvReading = null;
let csvUnit = null;

const csvNote = (text) => { $('#csv-note').textContent = text; };

function csvWorkouts() {
  if (!csvReading || (csvReading.needsUnit && !csvUnit)) return null;
  return csvReading.parse(csvUnit);
}

function renderCsvReview() {
  const panel = $('#csv-review');
  panel.classList.toggle('hidden', !csvReading);
  if (!csvReading) return;
  $('#csv-source').textContent = t('From {source}', { source: csvReading.source });
  $('#csv-unit').classList.toggle('hidden', !csvReading.needsUnit);
  if (csvReading.needsUnit) {
    chips($('#csv-unit-chips'),
      [{ label: t('Pounds (lb)'), v: 'lb' }, { label: t('Kilograms (kg)'), v: 'kg' }],
      (i) => i.v === csvUnit,
      (i) => { csvUnit = i.v; renderCsvReview(); });
  }
  const workouts = csvWorkouts();
  $('#csv-holds').textContent = workouts ? LiftWorkoutCSV.describe(workouts) : '';
  $('#csv-do-import').disabled = !(workouts && workouts.length);
}

function closeCsvReview() {
  csvReading = null;
  csvUnit = null;
  renderCsvReview();
}

$('#csv-import').onclick = () => $('#csv-file').click();
$('#csv-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  csvNote('');
  let text;
  try {
    text = LiftWorkoutCSV.decode(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    closeCsvReview();
    csvNote(t('Could not read that file.'));
    return;
  }
  try {
    csvReading = LiftWorkoutCSV.read(text);
    csvUnit = null;
    renderCsvReview();
    $('#csv-review').scrollIntoView({ block: 'nearest' });
  } catch (err) {
    closeCsvReview();
    csvNote(t("That doesn't look like an export from Strong, Hevy or FitNotes."));
  }
};
$('#csv-cancel').onclick = closeCsvReview;
$('#csv-do-import').onclick = () => {
  const imported = csvWorkouts();
  if (!imported || !imported.length) return;
  const outcome = LiftWorkoutCSV.apply(imported, workouts, uid);
  save(KEY.workouts, workouts);
  closeCsvReview();
  csvNote(LiftWorkoutCSV.summary(outcome));
  render();
};

$('#csv-export').onclick = () => {
  const text = LiftWorkoutCSV.exportText(LiftWorkoutCSV.exportRows(workouts));
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `lift-training-${todayKey()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};


/* ---------------- appearance ---------------- */

/* System / Light / Dark. appearance.js owns the choice and the palette switch;
 * this renders the chips and redraws, because canvas charts are drawn with the
 * palette's colours at draw time and do not change by themselves. */
function renderAppearance() {
  const labels = { system: t('System'), light: t('Light'), dark: t('Dark') };
  chips($('#appearance-mode'),
    LiftAppearance.CHOICES.map((v) => ({ label: labels[v], v })),
    (i) => i.v === LiftAppearance.get(),
    (i) => LiftAppearance.set(i.v));
}
LiftAppearance.onChange(() => { renderAppearance(); render(); });
renderAppearance();

/* ---------------- language ---------------- */

/* System / English / Español, beside Appearance. i18n.js keeps the choice
 * (lift.language) and reloads the page, because every word is read as the
 * screen is built. A language is named in itself, so neither is translated. */
function renderLanguage() {
  const labels = { system: t('System'), en: 'English', es: 'Español' };
  chips($('#language-mode'),
    LiftI18n.CHOICES.map((v) => ({ label: labels[v], v })),
    (i) => i.v === LiftI18n.choice(),
    (i) => { if (i.v !== LiftI18n.choice()) LiftI18n.set(i.v); });
}
renderLanguage();

/* ---------------- canvases follow their width ----------------
 *
 * Charts and route maps are canvases drawn at their element's width at the
 * time, so they need drawing again when that width changes: a rotation, a
 * desktop window dragged wider, a fold opened, or a card moving into or out of
 * a two-column grid (see "large screens" in style.css). Watching the content
 * and the two full-screen overlays rather than the window catches every one.
 *
 * Only a change in width counts, and each canvas redraws itself from what it
 * was last drawn with -- nothing re-renders, so an open form or a half-typed
 * field is left alone. A canvas already drawn at its current width is skipped,
 * so a pane growing taller as it renders cannot loop back into another draw. */
let canvasTimer = null;
const observedWidths = new WeakMap();
const redrawCanvases = () => {
  clearTimeout(canvasTimer);
  canvasTimer = setTimeout(() => {
    document.querySelectorAll('canvas').forEach((canvas) => {
      const w = canvas.clientWidth;
      if (canvas.redraw && w && w !== canvas.drawnWidth) canvas.redraw();
    });
  }, 150);
};
if ('ResizeObserver' in window) {
  const watcher = new ResizeObserver((entries) => {
    let changed = false;
    entries.forEach((entry) => {
      const width = Math.round(entry.contentRect.width);
      if (width && width !== observedWidths.get(entry.target)) changed = true;
      observedWidths.set(entry.target, width);
    });
    if (changed) redrawCanvases();
  });
  [$('main'), $('#recording'), $('#review')].forEach((node) => watcher.observe(node));
} else {
  window.addEventListener('resize', redrawCanvases);
}

render();
// A live session from before a reload holds the screen again.
syncScreenHold();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------------- COOK ----------------
 *
 * Recipes, the week's plan, and the shopping list that falls out of it.
 *
 * The client half. The trainer half is the COOK page in Coach, which authors
 * the same planned-meal shapes and sends them here as a link.
 *
 * Shapes mirror the Android and iOS builds exactly — recipes store macros PER
 * SERVING and scaling happens at the point of use, so a plan can move between
 * the three clients without a conversion step.
 */

/* Grouping key for an ingredient with no unit — "2 eggs", "1 banana".
 *
 * A sentinel, not a unit. It keeps counts in their own bucket during
 * aggregation, so two cloves of garlic are never added to two cups of
 * anything, and the shopping list drops it when printing, because
 * "2 x banana" is not how anyone writes a shopping list.
 *
 * Contains a null character so it can never collide with something typed. The
 * same value exists in both native builds; all three must agree. */
const COUNT_UNIT = '\u0000count';

const COOK_UNITS = new Set([
  'g', 'kg', 'mg', 'ml', 'l',
  'tsp', 'tbsp', 'cup', 'cups', 'oz', 'lb', 'lbs',
  'clove', 'cloves', 'slice', 'slices', 'scoop', 'scoops',
  'can', 'cans', 'pinch', 'handful',
]);

/* Unit words spelled out, as US recipe sites write them ("1.5 pounds ground
 * beef"), each stored as the abbreviation above. Storing the abbreviation is
 * the whole design: costing, shopping-list grouping and the count sentinel
 * already key on it, so a spelled-out line behaves exactly like its
 * abbreviated twin and nothing downstream changes.
 *
 * The same table, word for word, is in LiftKit's IngredientParser.swift, the
 * Android kit's IngredientParser.kt and Coach web's coach/parser.js. Deliberately
 * not here: fl oz, a bare t or T, c., pt, qt, stick, or anything that needs a
 * density. */
const COOK_SPELLED_UNITS = {
  gram: 'g', grams: 'g', gramme: 'g', grammes: 'g',
  kilogram: 'kg', kilograms: 'kg', kilogramme: 'kg', kilogrammes: 'kg',
  kilo: 'kg', kilos: 'kg',
  milligram: 'mg', milligrams: 'mg', milligramme: 'mg', milligrammes: 'mg',
  ounce: 'oz', ounces: 'oz',
  pound: 'lb', pounds: 'lb',
  teaspoon: 'tsp', teaspoons: 'tsp',
  tablespoon: 'tbsp', tablespoons: 'tbsp',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml',
  liter: 'l', liters: 'l', litre: 'l', litres: 'l',
};

/* Every whitespace character, written out rather than left to a platform's
 * idea of whitespace: U+0009-U+000D, U+0020, U+00A0, U+1680, U+2000-U+200A,
 * U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF (JavaScript's \s). Before
 * parsing, each one becomes a plain space, so a non-breaking space or a tab
 * pasted from a recipe page splits words like a space does. rawText keeps the
 * line as it was. The same set, character for character, is in all four
 * parsers. */
const COOK_WHITESPACE = /[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]/g;

/* The vulgar fractions read as quantities, each as [numerator, denominator]:
 * the eighteen in Unicode that name a fraction, alone ("½ cup") or after a
 * whole number with or without a space ("1½", "1 ½"). Not ⅟ (U+215F), which
 * is half of a fraction, or ↉ (U+2189), zero thirds. The same eighteen are in
 * all four parsers. */
const COOK_VULGAR_FRACTIONS = {
  '¼': [1, 4], '½': [1, 2], '¾': [3, 4],
  '⅐': [1, 7], '⅑': [1, 9], '⅒': [1, 10], '⅓': [1, 3], '⅔': [2, 3],
  '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6],
  '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8],
};

/* What may follow a quantity, checked once it has been read. The line is not
 * read at all when the next character after any spaces is a number character
 * (Unicode category N: a digit, a vulgar fraction, a superscript, another
 * script's digit) or a slash, or is one of . , - ‐ ‑ ‒ – — − followed, after
 * any spaces, by a number character: "1 2 eggs", "1,5 kg", "1,000 g", "1-2
 * cups", "1/2/3", "2² cups". Each of those is a number this parser cannot
 * read, and stopping short of it would be a confident wrong quantity. A dash
 * before a letter is fine: "1/2-inch piece ginger". */
const COOK_NOT_A_QUANTITY_END = /^ *(?:[\p{N}/\u2044]|[.,\-\u2010-\u2014\u2212] *\p{N})/u;

/* The punctuation trimmed from the end of a unit word, so "2 tbsp. oil",
 * "2 tbsp: oil" and "1 cup; sugar" all read the unit. Only the end, and only
 * these four: "(tbsp)", "tbsp)" and "tbsp-" are not units. The same four are
 * in all four parsers. */
const COOK_UNIT_TRAILING_PUNCTUATION = /[.,:;]+$/;

/* Reads the quantity off the front of a normalized line with no leading
 * spaces, returning it with the rest of the line (leading spaces dropped), or
 * null to give up on the line. A quantity is a decimal ("2", "1.5", "1.",
 * ".5"; ASCII digits and at most one point), a fraction of whole numbers
 * ("1/2", the fraction slash U+2044 read as "/"), a whole number then spaces
 * then a fraction ("1 1/2"), or a vulgar fraction, alone or after a whole
 * number ("½", "1½", "1 ½"). Every number in it must be finite and a
 * denominator must not be zero. */
function cookTakeQuantity(text) {
  let s = text;
  const digits = () => (s.match(/^[0-9]*/))[0];
  // A run of digits as a number, or null when it is too long to be finite.
  const number = (run) => { const v = Number(run); return Number.isFinite(v) ? v : null; };
  const vulgar = () => (Object.prototype.hasOwnProperty.call(COOK_VULGAR_FRACTIONS, s[0])
    ? COOK_VULGAR_FRACTIONS[s[0]] : null);
  // "/" or U+2044 and a nonzero whole denominator, consumed only if all there.
  const takeDenominator = () => {
    if (s[0] !== '/' && s[0] !== '\u2044') return null;
    const saved = s;
    s = s.slice(1);
    const run = digits();
    const d = run ? number(run) : null;
    if (!d) { s = saved; return null; }
    s = s.slice(run.length);
    return d;
  };

  let value;
  const lead = vulgar();
  if (lead) {
    s = s.slice(1);
    value = lead[0] / lead[1];
  } else {
    const run = (s.match(/^[0-9.]*/))[0];
    if (!run) return null;
    if (run.includes('.')) {
      // One point at most, and at least one digit: "1.2.3" and "." are not numbers.
      if (!/^(?:[0-9]+\.[0-9]*|\.[0-9]+)$/.test(run)) return null;
      value = number(run);
      s = s.slice(run.length);
    } else {
      value = number(run);
      s = s.slice(run.length);
      if (value === null) return null;
      const denominator = takeDenominator();
      const fraction = denominator === null ? vulgar() : null;
      if (denominator !== null) {
        value /= denominator;
      } else if (fraction) {
        s = s.slice(1);
        value += fraction[0] / fraction[1];
      } else if (s.startsWith(' ')) {
        // "1 1/2" or "1 ½" — a whole number, spaces, then a fraction.
        const saved = s;
        s = s.trimStart();
        const after = vulgar();
        const numerator = after ? '' : digits();
        if (after) {
          s = s.slice(1);
          value += after[0] / after[1];
        } else if (numerator && number(numerator) !== null) {
          s = s.slice(numerator.length);
          const d = takeDenominator();
          if (d !== null) value += number(numerator) / d;
          else s = saved;
        } else {
          s = saved;
        }
      }
    }
  }

  if (value === null || !Number.isFinite(value)) return null;
  if (COOK_NOT_A_QUANTITY_END.test(s)) return null;
  return { qty: value, rest: s.trimStart() };
}

/* Pulls a quantity and unit off the front of a typed ingredient line.
 *
 * Deliberately small. It handles the shapes people actually type and gives up
 * cleanly on everything else, leaving `item` undefined so the shopping list
 * shows the raw line instead. Guessing harder here would produce confident
 * wrong quantities, which is worse than an unparsed line the reader can
 * check.
 *
 * dugcanlift-kit's data/ingredient-lines.json is the case table all four
 * parsers are checked against; a copy is in fixtures/. */
function parseIngredient(raw) {
  const quantity = cookTakeQuantity(raw.replace(COOK_WHITESPACE, ' ').trimStart());
  if (quantity === null) return { rawText: raw };
  const { qty, rest } = quantity;

  const firstWord = rest.split(' ')[0];
  const candidate = firstWord.toLowerCase().replace(COOK_UNIT_TRAILING_PUNCTUATION, '');

  let unit = null;
  let item;
  // An own-property check, so "constructor" or "toString" is never a unit.
  const spelled = Object.prototype.hasOwnProperty.call(COOK_SPELLED_UNITS, candidate)
    ? COOK_SPELLED_UNITS[candidate] : null;
  const known = COOK_UNITS.has(candidate) ? candidate : spelled;
  if (known) {
    unit = known;
    item = rest.slice(firstWord.length).trim();
  } else {
    item = rest.trim();
  }

  if (!item) return { rawText: raw };

  return {
    rawText: raw,
    item,
    qty,
    unit: unit || COUNT_UNIT,
    grams: unit === 'g' ? qty : null,
  };
}

/* Counts print bare — "2", not "2 x banana". The kit's ShoppingAmountFormat
 * (dough.js): two decimals, half-up on the shortest decimal string, so the
 * screen says what Share and Print say. */
function amountsLabel(amounts) {
  return cookTextAmountsLabel(amounts);
}

const trimNum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const servingsLabel = (v) => (v === 1 ? t('1 serving') : t('{n} servings', { n: trimNum(v) }));
const recipeById = (id) => recipes.find((r) => r.id === id);

/* Today plus six. A plan is a week you are shopping for, not a calendar. */
function cookWeek() {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    out.push(dateKey(d));
  }
  return out;
}

/* Aggregates ingredients across planned meals.
 *
 * Amounts scale by each meal's servings against the recipe's own serving
 * count, so planning two servings of a four-serving recipe buys half. The
 * aggregation is shopping.js's, the same one "Add ingredients to the list"
 * runs, so the two cannot disagree. */
function buildShoppingList(meals) {
  return LiftShopping.aggregate(meals.map((meal) => ({ recipe: recipeById(meal.recipeId), servings: meal.servings })));
}

/* ---------------- COOK views ---------------- */

let cookSection = 'recipes';
let editingRecipeId = null;
// What a "Send to LIFT" link brought that the form has no field for -- the
// page's address and credit -- held until Save. See receiveRecipeLink.
let recipeLinkSource = null;

function renderCook() {
  chips($('#cook-sections'),
    [{ label: t('Recipes'), v: 'recipes' }, { label: t('Plan'), v: 'plan' }, { label: t('Shopping'), v: 'shopping' },
      { label: t('Dough'), v: 'dough' }],
    (i) => i.v === cookSection,
    (i) => {
      cookSection = i.v;
      // A search is for the list in front of you, not something to come back to,
      // and so is a tag chip.
      $('#recipe-search').value = '';
      recipeTagChip = null;
      $('#recipe-form').classList.add('hidden');
      $('#rp-panel').classList.add('hidden');
      $('#rb-panel').classList.add('hidden');
      $('#rl-note').classList.add('hidden');
      closeRecipeCatalog();
      // The plan's sheets belong to the plan.
      fill.suggestions = null;
      $('#fill-panel').classList.add('hidden');
      $('#picker').classList.add('hidden');
      closeMovePanel();
      render();
    });

  const filling = !$('#fill-panel').classList.contains('hidden');
  $('#cook-recipes').classList.toggle('hidden', cookSection !== 'recipes');
  $('#cook-plan').classList.toggle('hidden', cookSection !== 'plan' || filling);
  $('#cook-shopping').classList.toggle('hidden', cookSection !== 'shopping');
  $('#cook-dough').classList.toggle('hidden', cookSection !== 'dough');

  if (cookSection === 'recipes') renderRecipes();
  if (cookSection === 'plan') renderPlan();
  if (cookSection === 'shopping') renderShopping();
  if (cookSection === 'dough') renderDough();
}

/* The recipe list's search: the title or any ingredient line as written,
 * case-insensitive, a plain substring. No ranking and no fuzzy match: the
 * list is a person's own, and their own words are what they will type. */
function recipeMatchesQuery(recipe, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (String(recipe.name || '').toLowerCase().includes(q)) return true;
  return (recipe.ingredients || []).some((i) => String(i.rawText || '').toLowerCase().includes(q));
}

/* The tag chips over the list: All, then each tag in use, most-used first,
 * in the spelling most recipes use (tags.js, the kit's LiftRecipeTags). One at
 * a time, and not remembered. A chip whose last recipe went falls back to All,
 * so the list is never filtered by a chip that is no longer there. */
let recipeTagChip = null;

function renderRecipeTagChips() {
  const row = $('#recipe-tags');
  const inUse = LiftRecipeTags.chips(recipes.map((r) => r.tags || []));
  recipeTagChip = LiftRecipeTags.selection(recipeTagChip, inUse);
  row.classList.toggle('hidden', !inUse.length);
  if (!inUse.length) { row.innerHTML = ''; return; }
  chips(row, [{ label: t('All'), v: null }, ...inUse.map((t) => ({ label: t, v: t }))],
    (i) => i.v === recipeTagChip,
    (i) => { recipeTagChip = i.v; renderRecipes(); });
}

/* The recipes the list shows: the search text AND the chip, sorted by name.
 * "Add all to the list" adds exactly these. */
function shownRecipes(list, query, chip) {
  return list.filter((r) => recipeMatchesQuery(r, query) && LiftRecipeTags.matches(r.tags || [], chip))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderRecipes() {
  const list = $('#recipe-list');
  list.innerHTML = '';
  $('#recipe-search').classList.toggle('hidden', !recipes.length);
  renderRecipeTagChips();

  if (!recipes.length) {
    renderAddAll([]);
    list.appendChild(el('p', 'muted',
      t('No recipes yet. Add one you already cook — the plan and the shopping list build themselves from here.')));
    return;
  }

  // The search text AND the chip: a recipe shows when it matches both.
  const query = $('#recipe-search').value;
  const shown = shownRecipes(recipes, query, recipeTagChip);
  renderAddAll(shown);
  if (!shown.length) {
    list.appendChild(el('p', 'muted', query.trim()
      ? t('No recipes match \u201c{query}\u201d.', { query: query.trim() })
      : t('No recipes match \u201c{query}\u201d.', { query: recipeTagChip })));
    return;
  }

  shown.forEach((r) => {
    // The card holds the recipe's button and its Share and Print, which a
    // button cannot: one button inside another is not valid HTML.
    const item = el('div', 'card recipeitem');
    // A real button, drawn as the card it is (button.linkcard, as the Last
    // route card): a clickable div left keyboard and switch users with no way
    // to open, edit or delete a recipe. The muted lines are divs, not <p>s,
    // because a button holds phrasing content only.
    const card = el('button', 'linkcard recipecard');
    card.type = 'button';
    const head = el('div', 'statline');
    head.appendChild(el('strong', null, r.name));
    head.appendChild(el('span', 'muted', servingsLabel(r.servings)));
    card.appendChild(head);

    // Deliberately not "0 kcal". An unknown that renders as zero becomes a
    // zero-calorie dinner in someone's day total.
    const n = r.nutritionPerServing;
    const macros = el('div', 'muted', n
      ? t('{kcal} kcal  P {p}  C {c}  F {f}', { kcal: trimNum(n.calories), p: trimNum(n.proteinG), c: trimNum(n.carbsG), f: trimNum(n.fatG) })
      : t('Macros not set'));
    // "estimated" after the macros, in the accent, as LIFT iPhone's card has
    // it. Only beside macros: an estimate of nothing says nothing.
    const mark = LiftRecipeCatalog.estimatedMark(n);
    if (n && mark) {
      macros.appendChild(document.createTextNode('  '));
      macros.appendChild(el('span', 'estimated-mark', mark));
    }
    card.appendChild(macros);

    if ((r.ingredients || []).length) {
      card.appendChild(el('div', 'muted',
        tn('{count} ingredient', '{count} ingredients', r.ingredients.length)));
    }
    if ((r.tags || []).length) card.appendChild(el('div', 'muted recipetags', r.tags.join(' \u00b7 ')));

    card.onclick = () => openRecipeForm(r.id);
    item.appendChild(card);

    const actions = el('div', 'recipeactions');
    // Cook: the recipe a step at a time, screen held (cook mode, below).
    const cook = el('button', 'ghost', t('Cook'));
    cook.type = 'button';
    cook.setAttribute('aria-label', t('Cook {name}', { name: r.name }));
    cook.onclick = () => openCookMode(r.id);
    actions.appendChild(cook);
    const share = el('button', 'ghost', t('Share'));
    share.type = 'button';
    share.setAttribute('aria-label', t('Share {name}', { name: r.name }));
    share.onclick = () => shareText(recipeShareText(r), share);
    const print = el('button', 'ghost', t('Print'));
    print.type = 'button';
    print.setAttribute('aria-label', t('Print {name}', { name: r.name }));
    print.onclick = () => printText(recipeShareText(r));
    actions.appendChild(share);
    actions.appendChild(print);
    // Duplicate: a variation saved at once, its form open on "... copy".
    const dup = el('button', 'ghost', t('Duplicate'));
    dup.type = 'button';
    dup.setAttribute('aria-label', LiftDuplicate.actionName(r.name));
    dup.onclick = () => duplicateRecipe(r.id);
    actions.appendChild(dup);
    item.appendChild(actions);
    if ((r.ingredients || []).length) addIngredientsControls(r, actions, item);
    list.appendChild(item);
  });
}

/* "Add ingredients to the list": a servings stepper that starts at the
 * recipe's own servings and moves by 0.5 (never under 0.5), then Add. Each
 * line the plan's aggregation makes of the recipe at those servings becomes
 * one added item, in the kit's words ("Chicken thigh, 600 g"). Nothing is
 * booked, and adding twice adds twice: an unmerged duplicate is one Remove
 * away, where merging would need a unit rule added lines do not have. */
function addIngredientsControls(r, actions, item) {
  const open = el('button', 'ghost', t('Add ingredients to the list'));
  open.type = 'button';
  open.setAttribute('aria-expanded', 'false');
  actions.appendChild(open);

  const panel = el('div', 'addpanel hidden');
  panel.id = `add-ingredients-${r.id}`;
  open.setAttribute('aria-controls', panel.id);
  let servings = LiftShopping.startServings(r);
  panel.appendChild(servingsStepper(t('Servings'), r.name, servings, (v) => { servings = v; }));

  const add = el('button', 'wide', t('Add'));
  add.type = 'button';
  add.setAttribute('aria-label', t("Add {name}'s ingredients to the list", { name: r.name }));
  const said = el('p', 'muted addsaid');
  said.setAttribute('role', 'status');
  add.onclick = () => {
    // The plan's own aggregate, one added item a line (shopping.js).
    const made = LiftShopping.addedItems([{ recipe: r, servings }], Date.now(), uid);
    shoppingItems = [...shoppingItems, ...made];
    save(KEY.shoppingItems, shoppingItems);
    said.textContent = LiftShopping.addedMessage(made.length);
  };
  panel.appendChild(add);
  panel.appendChild(said);

  open.onclick = () => {
    const opening = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !opening);
    open.setAttribute('aria-expanded', String(opening));
    if (opening) said.textContent = '';
  };
  item.appendChild(panel);
}

/* A servings stepper: 0.5 at a time, never under 0.5 (shopping.js). `label`
 * is the word beside it, or the recipe's name (an element) in a list of
 * several; the buttons are named by the recipe either way. */
function servingsStepper(label, name, start, onChange) {
  let servings = start;
  const row = el('div', 'stepperrow');
  row.appendChild(typeof label === 'string' ? el('span', 'stepperlabel', label) : label);
  const value = el('span', 'steppervalue');
  value.setAttribute('aria-live', 'polite');
  const step = (by, text, spoken) => {
    const b = el('button', 'ghost stepbtn', text);
    b.type = 'button';
    b.setAttribute('aria-label', spoken);
    b.onclick = () => { servings = LiftShopping.stepServings(servings, by); onChange(servings); show(); };
    return b;
  };
  const fewer = step(-1, '\u2212', t('{name}, half a serving fewer', { name }));
  const more = step(1, '+', t('{name}, half a serving more', { name }));
  const show = () => {
    value.textContent = servingsLabel(servings);
    fewer.disabled = servings <= LiftShopping.SERVINGS_MIN;
  };
  row.appendChild(value);
  row.appendChild(fewer);
  row.appendChild(more);
  show();
  return row;
}

/* "Add all to the list" (LIFT superproject,
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 30). A collection is a tag: with a tag chip selected, a button under
 * the chips opens a sheet listing every recipe shown -- the chip and the
 * search text both apply -- each with the Add ingredients stepper, starting at
 * its own servings. Add puts one aggregate of them on the list as added lines,
 * exactly as Add ingredients does for one: they never merge with what is
 * there. Nothing is stored about the sheet. */
let addAllOpen = false;
let addAllSaid = '';
let addAllChip = null;
const addAllServings = new Map();

function renderAddAll(shown) {
  const box = $('#recipe-addall');
  box.innerHTML = '';
  // Another chip is another collection: the sheet and what it said start over.
  if (recipeTagChip !== addAllChip) { addAllOpen = false; addAllSaid = ''; addAllChip = recipeTagChip; }
  // A status line that stays in the page, so what Add did is announced.
  const said = $('#recipe-addall-said');
  if (said.textContent !== addAllSaid) said.textContent = addAllSaid;
  if (!recipeTagChip) return;

  const open = el('button', 'wide ghost', LiftShopping.ADD_ALL);
  open.type = 'button';
  open.id = 'recipe-addall-open';
  open.disabled = !shown.length;
  open.setAttribute('aria-expanded', String(addAllOpen));
  open.setAttribute('aria-controls', 'recipe-addall-panel');
  open.onclick = () => {
    addAllOpen = !addAllOpen;
    addAllSaid = '';
    addAllServings.clear();
    renderRecipes();
    if (addAllOpen) $('#recipe-addall-panel').focus({ preventScroll: false });
  };
  box.appendChild(open);

  if (addAllOpen && shown.length) {
    const panel = el('div', 'card addallpanel');
    panel.id = 'recipe-addall-panel';
    panel.tabIndex = -1;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', 'recipe-addall-title');
    const title = el('strong', null, LiftShopping.ADD_ALL);
    title.id = 'recipe-addall-title';
    panel.appendChild(title);
    panel.appendChild(el('p', 'muted', LiftShopping.addAllHeading(recipeTagChip, shown.length)));
    shown.forEach((r) => {
      if (!addAllServings.has(r.id)) addAllServings.set(r.id, LiftShopping.startServings(r));
      const label = el('span', 'stepperlabel');
      label.appendChild(el('span', null, r.name));
      if (!(r.ingredients || []).length) label.appendChild(el('span', 'muted noingredients', LiftShopping.NO_INGREDIENTS));
      panel.appendChild(servingsStepper(label, r.name, addAllServings.get(r.id), (v) => addAllServings.set(r.id, v)));
    });
    const add = el('button', 'wide', t('Add'));
    add.type = 'button';
    add.onclick = () => {
      const portions = shown.map((r) => ({ recipe: r, servings: addAllServings.get(r.id) }));
      const made = LiftShopping.addedItems(portions, Date.now(), uid);
      shoppingItems = [...shoppingItems, ...made];
      save(KEY.shoppingItems, shoppingItems);
      addAllOpen = false;
      addAllSaid = LiftShopping.addedMessage(made.length);
      renderRecipes();
      $('#recipe-addall-open').focus({ preventScroll: true });
    };
    const cancel = el('button', 'wide ghost', t('Cancel'));
    cancel.type = 'button';
    cancel.onclick = () => {
      addAllOpen = false;
      renderRecipes();
      $('#recipe-addall-open').focus({ preventScroll: true });
    };
    panel.appendChild(add);
    panel.appendChild(cancel);
    box.appendChild(panel);
  }
}

/* Duplicate a recipe (spec section 31): a new recipe with a new id, now as
 * its import time and the kit's copy name, carrying everything else the
 * original stores, tags and sources included (duplicate.js). Saved at once,
 * and its form opens on it: Cancel keeps the copy, Delete removes it. */
function duplicateRecipe(id) {
  const original = recipeById(id);
  if (!original) return;
  const copy = LiftDuplicate.recipe(original, recipes, uid, Date.now());
  recipes.push(copy);
  save(KEY.recipes, recipes);
  render();
  openRecipeForm(copy.id);
}

// Only the list: a full render would redraw nothing else, and the field keeps
// its focus and caret.
$('#recipe-search').addEventListener('input', () => renderRecipes());

/* A recipe as Share and Print give it: dough.js's recipeText, the kit's words.
 * The per-serving line needs all four macros as numbers; anything less is
 * "macros not set" there, as it is on the card. */
function recipeShareText(r) {
  const n = r.nutritionPerServing;
  const macros = n && ['calories', 'proteinG', 'carbsG', 'fatG'].every((k) => Number.isFinite(n[k])) ? n : null;
  return recipeText({
    title: r.name,
    servings: r.servings,
    ingredients: (r.ingredients || []).map((i) => i.rawText),
    steps: r.steps || [],
    perServing: macros,
  });
}

/* Share is the system share sheet where the browser has one. Without it, or
 * when it refuses, the text goes to the clipboard and the button says so for
 * a moment -- the bookmarklet panel's Copy does the same. Closing the sheet
 * is not a failure and copies nothing. */
async function shareText(text, button) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const label = button.textContent;
  let said = t('Copy failed');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      said = t('Copied');
    } catch (e) { /* said stays the failure */ }
  }
  button.textContent = said;
  setTimeout(() => { button.textContent = label; }, 2000);
}

/* Print puts the text in #print-text and prints that alone (style.css's print
 * rule, keyed on the body's class), so the page's own print from the browser
 * menu is unchanged. */
function printText(text) {
  $('#print-text').textContent = text;
  document.body.classList.add('printing-text');
  window.print();
}
window.addEventListener('afterprint', () => {
  document.body.classList.remove('printing-text');
  $('#print-text').textContent = '';
});

const RECIPE_DETAIL_INPUTS = { saturatedFatG: '#r-sat', sugarG: '#r-sugar', sodiumMg: '#r-sodium' };

function renderRecipeMoreSummary() {
  const filled = Object.values(RECIPE_DETAIL_INPUTS)
    .filter((selector) => LiftNutrients.parseField($(selector).value) != null).length;
  $('#r-more-summary').textContent = filled ? t('More nutrients \u00b7 {n} filled', { n: filled }) : t('More nutrients');
}

/* A stored macro shown in the form as the recipe cards show it (trimNum, two
 * places), so a catalogue recipe divided by 6 reads 149.68 rather than
 * 149.68333333333334. The stored figure is kept beside it, and Save writes it
 * back unchanged unless the field was edited: reopening a recipe to rename it
 * must not round the numbers it was saved with. */
function showStoredMacro(selector, value) {
  const field = $(selector);
  const known = Number.isFinite(value);
  field.value = known ? trimNum(value) : '';
  field.dataset.stored = known ? String(value) : '';
  field.dataset.shown = field.value;
}

function openRecipeForm(id) {
  editingRecipeId = id;
  recipeLinkSource = null;
  $('#rl-note').classList.add('hidden');
  const r = id ? recipeById(id) : null;
  $('#r-name').value = r ? r.name : '';
  $('#r-servings').value = r ? r.servings : 1;
  // Grams on the recipe, the person's preferred unit on screen -- the same
  // rule the food form follows.
  $('#r-weight').value = r && r.totalWeightGrams > 0
    ? FoodAmount.trim(FoodAmount.UNITS[servingUnitKey()].fromGrams(r.totalWeightGrams))
    : '';
  renderRecipeWeightUnit();
  $('#r-ingredients').value = r ? (r.ingredients || []).map((i) => i.rawText).join('\n') : '';
  $('#r-steps').value = r ? (r.steps || []).join('\n') : '';
  editingTags = r ? LiftRecipeTags.normalize(r.tags || []) : [];
  $('#r-tag-input').value = '';
  renderEditingTags();
  const n = r && r.nutritionPerServing;
  showStoredMacro('#r-cal', n ? n.calories : null);
  showStoredMacro('#r-p', n ? n.proteinG : null);
  showStoredMacro('#r-c', n ? n.carbsG : null);
  showStoredMacro('#r-f', n ? n.fatG : null);
  // Blank rather than a zero nobody measured: fiber is often unknown on a
  // recipe that has the other four. A stored 0 is a figure and reopens as 0.
  const fiber = LiftNutrients.storedFiber(n);
  showStoredMacro('#r-fib', fiber);
  $('#r-delete').classList.toggle('hidden', !r);

  // A recipe already carrying macros counts as typed: reopening it to add one
  // more ingredient must not throw away numbers that were already right.
  // Fiber counts as typed only when the recipe states it, 0 included, so a
  // recipe without it stays open to the ingredient tally.
  ['#r-cal', '#r-p', '#r-c', '#r-f'].forEach((selector) => {
    $(selector).dataset.typed = n ? '1' : '';
  });
  $('#r-fib').dataset.typed = fiber == null ? '' : '1';
  // The same for the three details: typed only when the recipe has one, so an
  // unknown sodium stays open to the ingredient tally.
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([field, selector]) => {
    const v = n ? LiftNutrients.value(n[field]) : null;
    $(selector).value = v == null ? '' : v;
    $(selector).dataset.typed = v == null ? '' : '1';
  });
  $('#r-more').open = false;
  renderRecipeMoreSummary();
  ingredientTally = null;
  $('#ing-query').value = '';
  $('#ing-results').innerHTML = '';
  $('#ing-tally').textContent = '';

  $('#recipe-form').classList.remove('hidden');
  $('#r-name').focus();
}

$('#recipe-new').onclick = () => openRecipeForm(null);
$('#r-cancel').onclick = () => {
  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  recipeLinkSource = null;
};

$('#r-delete').onclick = () => {
  if (!editingRecipeId) return;
  recipes = recipes.filter((r) => r.id !== editingRecipeId);
  // Unlogged plan entries for a deleted recipe go too. Logged ones stay: the
  // food entry they produced carries its own copy of the numbers, and history
  // must not change because a recipe was tidied up later.
  plan = plan.filter((m) => m.recipeId !== editingRecipeId || m.loggedFoodEntryId);
  save(KEY.recipes, recipes);
  save(KEY.plan, plan);
  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  render();
};

$('#r-save').onclick = () => {
  const name = $('#r-name').value.trim();
  if (!name) return;

  const num = (sel) => {
    const raw = $(sel).value.trim();
    if (raw === '') return null;
    // Untouched since it was shown: the stored figure, not its rounding.
    const field = $(sel);
    if (field.dataset.stored && raw === field.dataset.shown) return parseFloat(field.dataset.stored);
    return parseFloat(raw);
  };
  const typed = [num('#r-cal'), num('#r-p'), num('#r-c'), num('#r-f'), num('#r-fib')];
  // Null unless something was actually typed — an untouched form must not
  // write zeros, which would later log as a zero-calorie meal. A blank fiber
  // is unknown and writes no key; a typed 0 is kept (nutrients.js).
  const nutrition = LiftNutrients.recipeNutrition(typed);
  // Saturated fat, sugar and sodium per serving, absent when blank. They live
  // on the macros, so a recipe with none of those cannot hold them either --
  // inventing a zero-calorie serving to carry a sodium figure would be worse.
  if (nutrition) {
    const details = {};
    Object.entries(RECIPE_DETAIL_INPUTS).forEach(([field, selector]) => {
      details[field] = LiftNutrients.parseField($(selector).value);
    });
    LiftNutrients.assign(nutrition, details);
  }
  carryEstimated(nutrition, editingRecipeId ? recipeById(editingRecipeId) : null);

  const servings = parseFloat($('#r-servings').value) || 1;

  storeRecipe({
    name,
    servings: servings > 0 ? servings : 1,
    steps: recipeLines($('#r-steps').value),
    nutritionPerServing: nutrition,
    // Written even when null, so clearing the field on an existing recipe
    // actually clears it -- the spread below would otherwise keep the old one.
    totalWeightGrams: recipeWeightGrams(),
    // Tags as the form holds them, with whatever is still typed in Add tag:
    // a tag typed and not yet added is what the person meant to keep.
    tags: LiftRecipeTags.normalize([...editingTags, $('#r-tag-input').value]),
    // A page's address and credit, when a "Send to LIFT" link filled the form.
    ...(editingRecipeId ? null : recipeLinkSource),
  }, $('#r-ingredients').value, editingRecipeId);

  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  recipeLinkSource = null;
  render();
};

/* Whether a recipe's macros are an estimate survives a save through the form,
 * edited or not. LIFT iPhone's rule, ported: there `nutritionIsEstimated` is a
 * property of the recipe that RecipeEditorView.save() never writes, so
 * changing a macro, or none, leaves it as it was. Here the flag lives inside
 * nutritionPerServing (`estimated`, BACKUP-FORMAT's nutrition-level spelling)
 * and the form rebuilds that object, so it is copied across from the stored
 * recipe. A new recipe has none to carry, which reads as not estimated, as it
 * does on the iPhone. Macros cleared to nothing leave nowhere to hold it --
 * the same as an iPhone backup, which writes `estimated` only beside macros. */
function carryEstimated(nutrition, previous) {
  const was = previous && previous.nutritionPerServing;
  if (nutrition && was && typeof was.estimated === 'boolean') nutrition.estimated = was.estimated;
  return nutrition;
}

const recipeLines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);

/* The one way a recipe enters the library: the form's Save and the
 * catalogue's Add both come through here. Ingredient lines are parsed here,
 * from the text as it finally stands -- the line is the contract, so a pasted
 * caption's wrong split or a catalogue line that does not parse costs an
 * unparsed line, never a confident wrong quantity. Editing spreads over the
 * stored recipe, so fields the form does not show (a catalogue recipe's
 * credit) are kept. */
function storeRecipe(fields, ingredientText, id) {
  const body = { ...fields, ingredients: recipeLines(ingredientText).map(parseIngredient) };
  // Tags are written only when there are some: an empty list is no key at all,
  // in storage and so in a backup. Fields without `tags` (the catalogue's Add)
  // leave a recipe's tags as they are; catalogue and page imports arrive
  // untagged.
  const withTags = (r) => {
    if (!('tags' in fields)) return r;
    const tags = LiftRecipeTags.normalize(fields.tags || []);
    const { tags: _, ...rest } = r;
    return tags.length ? { ...rest, tags } : rest;
  };
  if (id) {
    recipes = recipes.map((r) => (r.id === id ? withTags({ ...r, ...body }) : r));
  } else {
    id = uid();
    recipes.push(withTags({ id, importedAt: Date.now(), ...body }));
  }
  save(KEY.recipes, recipes);
  return id;
}

/* The editor's tags: chips with a Remove each, and Add tag, which suggests
 * the tags other recipes already use (a datalist). The field stops at 40
 * characters; the rule itself never cuts, so a longer tag from a backup or
 * another build is kept whole. Enter adds, as the button does. */
let editingTags = [];

function renderEditingTags() {
  const box = $('#r-tags');
  box.innerHTML = '';
  editingTags.forEach((tag) => {
    const chip = el('button', 'chip on', `${tag} \u00d7`);
    chip.type = 'button';
    chip.setAttribute('aria-label', t('Remove {tag}', { tag }));
    chip.onclick = () => {
      editingTags = editingTags.filter((t) => t !== tag);
      renderEditingTags();
      $('#r-tag-input').focus({ preventScroll: true });
    };
    box.appendChild(chip);
  });
  const inUse = LiftRecipeTags.chips(recipes.map((r) => r.tags || []));
  const list = $('#r-tag-suggestions');
  list.innerHTML = '';
  LiftRecipeTags.suggestions($('#r-tag-input').value, editingTags, inUse).forEach((t) => {
    const option = el('option');
    option.value = t;
    list.appendChild(option);
  });
}

function addTypedTag() {
  const field = $('#r-tag-input');
  const next = LiftRecipeTags.normalize([...editingTags, field.value]);
  field.value = '';
  editingTags = next;
  renderEditingTags();
  field.focus({ preventScroll: true });
}

$('#r-tag-add').onclick = () => addTypedTag();
$('#r-tag-input').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') { ev.preventDefault(); addTypedTag(); }
});
$('#r-tag-input').addEventListener('input', () => renderEditingTags());

/* Paste a recipe. Coach web's flow (coach/app.js), on this form.
 *
 * The way in for a recipe found anywhere else, and it touches no network at
 * all: a browser may not fetch another site's page, so the address bar is no
 * use and the text is.
 *
 * parseCaption (recipe-import.js) only PROPOSES a split. Nothing is saved here
 * -- it fills the recipe form and the person checks it, which is the whole
 * safety argument. The form's two textareas are already one-per-line, so the
 * editor the split lands in is the editor that already existed, and a wrong
 * split costs an edit rather than a number. parseIngredient still reads the
 * quantities on Save, from the text as edited.
 */
$('#rp-open').onclick = () => {
  closeRecipeCatalog();
  $('#rb-panel').classList.add('hidden');
  $('#rl-note').classList.add('hidden');
  $('#rp-panel').classList.remove('hidden');
  $('#rp-note').textContent = '';
  $('#rp-text').focus();
};
$('#rp-cancel').onclick = () => $('#rp-panel').classList.add('hidden');

/* Import from a photo. The same panel as Paste a recipe: up to four pictures,
 * in the order the file picker gives them, read on this device by the kit's
 * vendored reader (ocr/photo-text.js, Tesseract.js under /lift/ocr/), and the
 * text put in the box -- replacing it, as a paste does. Nothing is saved: the
 * person reads it over, taps Read it, checks the split and saves, and
 * parseIngredient still reads every number from the text as finally edited.
 *
 * The reader is loaded the first time a picture is picked, never before, and
 * only from this site: the files are ours, and sw.js keeps them in a cache of
 * their own on first use. The pictures stay in this page's memory while they
 * are read and are never stored, backed up or sent. */
LiftPhotoText.configure({ base: '/lift/ocr/' });
let photoReading = false;

$('#rp-photo').onclick = () => {
  if (photoReading) return;
  $('#rp-open').click();
  // Cancelling the picker changes nothing: no change event, the box as it was.
  $('#rp-photo-input').click();
};

$('#rp-photo-input').addEventListener('change', async () => {
  const input = $('#rp-photo-input');
  const files = [...(input.files || [])].slice(0, LiftPhotoText.MAX_PICTURES);
  // Reset at once, so picking the same picture again is a change too.
  input.value = '';
  if (!files.length || photoReading) return;
  photoReading = true;
  $('#rp-photo').disabled = true;
  $('#rp-panel').classList.remove('hidden');
  $('#rp-note').textContent = t('Reading the photo\u2026');
  let text = '';
  try {
    text = await LiftPhotoText.read(files);
  } catch (e) {
    // Offline before the reader was ever cached, or a picture the browser
    // cannot open: the same failure line as a picture with no text.
    text = '';
  }
  photoReading = false;
  $('#rp-photo').disabled = false;
  if (text.trim()) {
    $('#rp-text').value = text;
    $('#rp-note').textContent = t('Check the numbers. A photo can misread them.');
  } else {
    $('#rp-note').textContent = t("Couldn't read any text in that photo. Try a clearer or closer one.");
  }
});

$('#rp-go').onclick = () => {
  const parsed = parseCaption($('#rp-text').value);

  if (!parsed.ingredientLines.length && !parsed.steps.length) {
    $('#rp-note').textContent =
      t('Nothing in that reads as a recipe. Paste the ingredients and steps as text.');
    return;
  }

  // Panel first: hiding it after the form scrolled into view would pull the
  // form up past the top of the screen.
  $('#rp-panel').classList.add('hidden');
  openRecipeForm(null);

  $('#r-name').value = parsed.name || '';
  $('#r-ingredients').value = parsed.ingredientLines.join('\n');
  $('#r-steps').value = parsed.steps.join('\n');
  // Only ever from an explicit "serves 4". A guessed yield silently divides
  // every macro by a number nobody chose, so an unstated one stays at the
  // form's own 1 and says so below.
  if (parsed.servings) $('#r-servings').value = parsed.servings;
  renderRecipeWeightEach();

  const advice = {
    labelled: t('Split on the headings in the text — check it read them right.'),
    inferred: t('The text labeled one section and this worked out the rest, so check the division.'),
    unsorted: t('The text had no headings, so everything landed in Ingredients — cut any method steps out and paste them into Method.'),
  }[parsed.split];

  $('#ing-tally').textContent = parsed.servings
    ? advice
    : advice + t(' The text did not say how many this serves; set it before saving.');
};

/* ---------------- Send to LIFT ----------------
 *
 * The kit's bookmarklet (dugcanlift-kit/bookmarklet/, bookmarklets.json's
 * liftWeb) runs on a recipe page the browser already has open and opens
 * https://www.dugcanlift.com/lift/#r1... carrying the page's address and the
 * raw text of its schema.org JSON-LD -- what Safari's share extension hands
 * LIFT iPhone. The payload is after the #, so it never reaches a server, and
 * nothing here requests the page: its address is kept as text, the recipe's
 * sourceUrl (BACKUP-FORMAT's name), and never opened.
 *
 * The kit's rules, which every build follows: read once and stripped at once
 * with history.replaceState, so a reload or a shared address never imports it
 * again; reviewed, then saved -- the blocks go to recipeFromJsonLdPayload
 * (recipe-import.js, Coach web's reader) and fill the ordinary recipe form, as
 * Paste a recipe does, and nothing is saved until Save. Servings come only
 * from the page's own yield; with none the form keeps its 1 and says so. The
 * page's own nutrition fills the macros and counts as typed, so a looked-up
 * ingredient fills only what the page left blank and never overwrites it --
 * the source's figures win, as LinkImportMacros has it on the iPhone. A link
 * that will not read, or carries no recipe, says so and fills nothing.
 */

// The shared words every build uses for this feature, LIFT put in.
const RECIPE_LINK_UNREADABLE =
  t('That recipe link could not be read, so nothing was added. Open the recipe page and tap Send to LIFT again.');
const RECIPE_LINK_NO_RECIPE =
  t('That page has no recipe LIFT can read. Copy the recipe text and use Paste a recipe instead.');

function fillRecipeFormFromPage(recipe) {
  $('#r-name').value = recipe.name;
  if (recipe.servings) $('#r-servings').value = recipe.servings;
  $('#r-ingredients').value = recipe.ingredientLines.join('\n');
  $('#r-steps').value = recipe.steps.join('\n');

  const n = recipe.nutritionPerServing;
  if (n) {
    showStoredMacro('#r-cal', n.calories);
    showStoredMacro('#r-p', n.proteinG);
    showStoredMacro('#r-c', n.carbsG);
    showStoredMacro('#r-f', n.fatG);
    ['#r-cal', '#r-p', '#r-c', '#r-f'].forEach((selector) => { $(selector).dataset.typed = '1'; });
    // Fibre and the three details only when the page stated them: an unstated
    // one stays blank, never zero, and open to the ingredient tally.
    if (n.fiberG != null) {
      showStoredMacro('#r-fib', n.fiberG);
      $('#r-fib').dataset.typed = '1';
    }
    Object.entries(RECIPE_DETAIL_INPUTS).forEach(([field, selector]) => {
      const v = LiftNutrients.value(n[field]);
      if (v == null) return;
      $(selector).value = LiftNutrients.roundField(field, v);
      $(selector).dataset.typed = '1';
    });
    renderRecipeMoreSummary();
  }
  renderRecipeWeightEach();
}

async function receiveRecipeLink() {
  const hash = location.hash;
  if (!LiftRecipeLink.isRecipeLink(hash)) return;
  // Before anything else, so a reload never reads it twice.
  history.replaceState(null, '', location.pathname + location.search);

  const link = await LiftRecipeLink.decode(hash);
  const recipe = link ? link.jsonld.map(recipeFromJsonLdPayload).find(Boolean) : null;

  cookSection = 'recipes';
  closeRecipeCatalog();
  $('#rp-panel').classList.add('hidden');
  $('#rb-panel').classList.add('hidden');
  showTab('cook');

  if (!recipe) {
    $('#rl-note-text').textContent = link ? RECIPE_LINK_NO_RECIPE : RECIPE_LINK_UNREADABLE;
    $('#rl-note').classList.remove('hidden');
    return;
  }

  openRecipeForm(null);
  fillRecipeFormFromPage(recipe);
  recipeLinkSource = { sourceUrl: link.url };
  if (recipe.author) recipeLinkSource.sourceAuthor = recipe.author;
  if (recipe.prepMinutes != null) recipeLinkSource.prepMinutes = recipe.prepMinutes;
  if (recipe.cookMinutes != null) recipeLinkSource.cookMinutes = recipe.cookMinutes;

  let site = t('the page');
  try { site = new URL(link.url).hostname.replace(/^www\./, ''); } catch (e) { /* keep "the page" */ }
  $('#ing-tally').textContent = t('From {site}. Check it, then Save.', { site })
    + (recipe.servings ? '' : t(' The page did not say how many this serves; set it before saving.'));
}

receiveRecipeLink();
window.addEventListener('hashchange', receiveRecipeLink);

/* Send recipes from your browser: the panel that hands the bookmarklet over.
 * bookmarklets.json is this site's own file, in SHELL, fetched the first time
 * the panel opens. A computer drags the link to its bookmarks bar; a phone
 * browser has no bar to drag to, so the address is there to copy into a
 * bookmark, and it runs by typing the bookmark's name in the address bar. */
let bookmarkletCode = null;

async function loadBookmarklet() {
  if (bookmarkletCode) return bookmarkletCode;
  const response = await fetch('bookmarklets.json');
  if (!response.ok) throw new Error(`bookmarklets.json: ${response.status}`);
  const code = (await response.json()).liftWeb;
  if (typeof code !== 'string' || !code.startsWith('javascript:')) throw new Error('bookmarklets.json: no liftWeb');
  bookmarkletCode = code;
  return code;
}

$('#rb-open').onclick = () => {
  closeRecipeCatalog();
  $('#rp-panel').classList.add('hidden');
  $('#rl-note').classList.add('hidden');
  $('#rb-panel').classList.remove('hidden');
  $('#rb-note').textContent = '';
  $('#rb-copy').textContent = t('Copy');
  loadBookmarklet().then((code) => {
    $('#rb-link').href = code;
    $('#rb-code').value = code;
  }, () => {
    $('#rb-note').textContent = t('The bookmark could not be loaded. Reload LIFT and try again.');
  });
};
$('#rb-done').onclick = () => $('#rb-panel').classList.add('hidden');

// Clicked here it would only look for a recipe on LIFT's own page.
$('#rb-link').onclick = (e) => {
  e.preventDefault();
  $('#rb-note').textContent =
    t('Drag it to your bookmarks bar, or tap Copy and save it as a bookmark. It works on a recipe page, not here.');
};

$('#rb-copy').onclick = () => {
  const field = $('#rb-code');
  if (!field.value) return;
  // The text is selected either way, so it can be copied by hand.
  const selectIt = (message) => {
    field.focus();
    field.select();
    $('#rb-note').textContent = message;
  };
  $('#rb-note').textContent = '';
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(field.value).then(
      () => { $('#rb-copy').textContent = t('Copied'); },
      () => selectIt(t('Copying was blocked. Select all of the text below and copy it.')));
  } else {
    // A browser with no clipboard API to ask.
    selectIt(t('Copy the selected text.'));
  }
};

/* ---------------- recipe catalogue ----------------
 *
 * LIFT iPhone's RecipeCatalogView: browse or search the bundled recipes, open
 * one, Add it to the library. The rules -- what is divided and what is not,
 * the serving count, search, credits -- are recipe-catalog.js, where node
 * tests them; this is the screen.
 *
 * recipes.json is 1 MB, so it is fetched from this site the first time the
 * catalogue opens, never at launch, and the service worker keeps it from then
 * on (cache-first, like road-food.json), so it opens again with no signal.
 * Nothing in it is requested from anywhere else: a row's sourceURL is a credit
 * printed as text, not a link this page follows. */

const RECIPE_DB = 'recipes.json';
let catalogRecipes = null;
let catalogLoading = null;
let catalogError = null;
let catalogSelected = null;
let catalogServings = LiftRecipeCatalog.DEFAULT_SERVINGS;
let catalogQueryTimer = null;

function loadRecipeCatalog() {
  if (catalogRecipes) return Promise.resolve(catalogRecipes);
  if (!catalogLoading) {
    catalogLoading = fetch(RECIPE_DB)
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then((raw) => {
        catalogRecipes = LiftRecipeCatalog.parse(raw);
        catalogError = null;
        return catalogRecipes;
      })
      .catch((e) => {
        // Cleared so opening the catalogue again tries again.
        catalogError = e;
        catalogLoading = null;
        throw e;
      });
  }
  return catalogLoading;
}

function openRecipeCatalog() {
  $('#rp-panel').classList.add('hidden');
  $('#rb-panel').classList.add('hidden');
  $('#rl-note').classList.add('hidden');
  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  $('#cook-actions').classList.add('hidden');
  $('#recipe-list').classList.add('hidden');
  $('#rc-panel').classList.remove('hidden');
  // Each visit starts fresh, as the iPhone's sheet does.
  catalogSelected = null;
  $('#rc-query').value = '';
  $('#rc-credits').classList.add('hidden');
  $('#rc-credits-toggle').textContent = t('Credits and licenses');
  $('#rc-credits-toggle').setAttribute('aria-expanded', 'false');
  renderRecipeCatalog();
  $('#rc-query').focus();
  loadRecipeCatalog().then(renderRecipeCatalog, renderRecipeCatalog);
}

function closeRecipeCatalog() {
  $('#rc-panel').classList.add('hidden');
  $('#cook-actions').classList.remove('hidden');
  $('#recipe-list').classList.remove('hidden');
  catalogSelected = null;
}

function catalogCard() {
  return el('div', 'card');
}

function renderRecipeCatalog() {
  const detail = !!catalogSelected;
  $('#rc-title').textContent = detail ? t('Add recipe') : t('Recipe catalog');
  $('#rc-browse').classList.toggle('hidden', detail);
  $('#rc-detail').classList.toggle('hidden', !detail);
  if (detail) renderCatalogDetail(catalogSelected);
  else renderCatalogList();
}

function renderCatalogList() {
  const list = $('#rc-list');
  list.innerHTML = '';
  const query = $('#rc-query').value;

  if (catalogError && !catalogRecipes) {
    const card = catalogCard();
    card.appendChild(el('p', 'muted', t('The recipe catalog could not be opened.')));
    list.appendChild(card);
    return;
  }
  if (!catalogRecipes) {
    const card = catalogCard();
    card.appendChild(el('p', 'muted', t('Loading…')));
    list.appendChild(card);
    return;
  }

  const found = LiftRecipeCatalog.isQuery(query)
    ? LiftRecipeCatalog.search(catalogRecipes, query)
    : LiftRecipeCatalog.browse(catalogRecipes);

  if (!found.length) {
    const card = catalogCard();
    card.appendChild(el('p', 'muted', t('Nothing matches that.')));
    list.appendChild(card);
  }

  found.forEach((r) => {
    // A real button drawn as a card, as the library's own recipe cards are.
    const row = el('button', 'card linkcard recipecard');
    row.type = 'button';
    const head = el('div', 'statline');
    head.appendChild(el('strong', null, r.name));
    if (r.servings != null) head.appendChild(el('span', 'muted', servingsLabel(r.servings)));
    row.appendChild(head);
    // Said here rather than only in the detail, so a browsing eye never reads
    // a whole-dish number as a portion.
    row.appendChild(el('div', 'muted', LiftRecipeCatalog.rowMacros(r)));
    row.appendChild(el('div', 'muted', tn('{count} ingredient', '{count} ingredients', r.ingredients.length)));
    row.onclick = () => {
      // Seeded from the source when it stated one, so the count starts
      // somewhere sensible rather than at a default to undo.
      catalogServings = r.servings != null ? r.servings : LiftRecipeCatalog.DEFAULT_SERVINGS;
      catalogSelected = r;
      renderRecipeCatalog();
      window.scrollTo(0, 0);
    };
    list.appendChild(row);
  });

  // The credit is the CC BY-SA obligation, not decoration, so it sits on the
  // screen that shows the data.
  const credits = $('#rc-credits');
  credits.innerHTML = '';
  LiftRecipeCatalog.credits(catalogRecipes).forEach((line) => credits.appendChild(el('p', 'muted', line)));
}

function renderCatalogDetail(r) {
  const box = $('#rc-detail');
  box.innerHTML = '';
  const C = LiftRecipeCatalog;

  const nav = el('div', 'row');
  const back = el('button', 'ghost', t('Back'));
  back.onclick = () => { catalogSelected = null; renderRecipeCatalog(); $('#rc-query').focus(); };
  const add = el('button', null, t('Add'));
  add.id = 'rc-add';
  add.onclick = () => addCatalogRecipe(r);
  nav.appendChild(back);
  nav.appendChild(add);
  box.appendChild(nav);

  const head = catalogCard();
  head.appendChild(el('strong', 'cardtitle', r.name));
  if (r.summary) head.appendChild(el('p', 'muted', r.summary));
  if (C.showsServingsStepper(r)) {
    // Only for a source that stated no yield: a published per-serving figure
    // is never rescaled, so there is no count to choose.
    // The iPhone's stepper, 1 to 48, drawn with Road Food's "+" and "−".
    const stepper = el('div', 'servingstep');
    stepper.setAttribute('role', 'group');
    stepper.setAttribute('aria-label', t('Servings'));
    const step = (id, symbol, label, by, disabled) => {
      const b = el('button', 'roadplus', symbol);
      b.type = 'button';
      b.id = id;
      b.setAttribute('aria-label', label);
      b.disabled = disabled;
      b.onclick = () => {
        catalogServings = C.servingsFor(r, catalogServings + by);
        renderCatalogDetail(r);
        const again = document.getElementById(id);
        (again && !again.disabled ? again : $('#rc-add')).focus();
      };
      return b;
    };
    stepper.appendChild(step('rc-less', '\u2212', t('One serving fewer'), -1, catalogServings <= C.MIN_SERVINGS));
    const count = el('span', null, servingsLabel(catalogServings));
    count.setAttribute('aria-live', 'polite');
    stepper.appendChild(count);
    stepper.appendChild(step('rc-more', '+', t('One serving more'), 1, catalogServings >= C.MAX_SERVINGS));
    head.appendChild(stepper);
    head.appendChild(el('p', 'muted', C.needsServings(r)
      ? t('This book states no yield, so the macros below are for the whole dish. Set how many it serves and they divide.')
      : t('This book states no yield. Set how many it serves.')));
  } else {
    head.appendChild(el('p', 'muted', servingsLabel(r.servings)));
  }
  if (r.prepMinutes != null && r.cookMinutes != null) {
    head.appendChild(el('p', 'muted', t('{prep} min prep \u00b7 {cook} min cook', { prep: r.prepMinutes, cook: r.cookMinutes })));
  }
  box.appendChild(head);

  const ing = catalogCard();
  ing.appendChild(el('strong', 'cardtitle', t('Ingredients ({n})', { n: r.ingredients.length })));
  r.ingredients.forEach((line) => {
    const row = el('div', 'statline');
    row.appendChild(el('span', null, line));
    // A line the parser cannot read is kept as written, and says so, so a
    // shopping list that prints it raw is no surprise.
    if (parseIngredient(line).qty == null) row.appendChild(el('span', 'muted', t('as written')));
    ing.appendChild(row);
  });
  box.appendChild(ing);

  if (r.steps.length) {
    const steps = catalogCard();
    steps.appendChild(el('strong', 'cardtitle', t('Method ({n})', { n: r.steps.length })));
    const ol = el('ol', 'catalogsteps');
    r.steps.forEach((step) => ol.appendChild(el('li', null, step)));
    steps.appendChild(ol);
    box.appendChild(steps);
  }

  const macros = catalogCard();
  macros.appendChild(el('strong', 'cardtitle', t('Macros')));
  const n = C.nutrition(r, catalogServings);
  if (n) {
    macros.appendChild(el('div', null, C.macroLine(n)));
    macros.appendChild(el('p', 'muted', C.needsServings(r)
      ? t('Per serving at {servings}.', { servings: servingsLabel(catalogServings) })
      : t('Per serving, as published.')));
  } else {
    macros.appendChild(el('p', 'muted', t('None.')));
  }
  if (r.nutritionNote) macros.appendChild(el('p', 'muted', r.nutritionNote));
  box.appendChild(macros);

  const source = catalogCard();
  source.appendChild(el('strong', 'cardtitle', t('Source')));
  source.appendChild(el('p', 'muted', r.attribution));
  source.appendChild(el('p', 'muted', r.license));
  box.appendChild(source);
}

/* Copies the recipe into the library, through the same save as the form. */
function addCatalogRecipe(r) {
  storeRecipe(LiftRecipeCatalog.libraryFields(r, catalogServings), r.ingredients.join('\n'), null);
  closeRecipeCatalog();
  render();
}

$('#rc-open').onclick = openRecipeCatalog;
$('#rc-done').onclick = () => { closeRecipeCatalog(); render(); };
$('#rc-query').addEventListener('input', () => {
  // A keystroke is not a query: debounced as the iPhone's search is.
  clearTimeout(catalogQueryTimer);
  catalogQueryTimer = setTimeout(renderRecipeCatalog, 200);
});
$('#rc-credits-toggle').onclick = () => {
  const box = $('#rc-credits');
  const open = box.classList.toggle('hidden') === false;
  $('#rc-credits-toggle').textContent = open ? t('Hide credits') : t('Credits and licenses');
  $('#rc-credits-toggle').setAttribute('aria-expanded', String(open));
};

/* A day's totals line, each " · " clause kept whole so a narrow card wraps
 * between clauses and never splits or cuts a number from its unit. */
function planTotalLine(text) {
  const p = el('p', 'muted plantotal');
  text.split(' · ').forEach((clause, i) => {
    if (i) p.appendChild(document.createTextNode(' · '));
    p.appendChild(el('span', null, clause));
  });
  return p;
}

function renderPlan() {
  const wrap = $('#cook-plan');
  wrap.innerHTML = '';

  if (!recipes.length) {
    wrap.appendChild(el('p', 'muted', t('Add a recipe first — the plan is built from them.')));
    return;
  }

  // Fill my week: offered whenever the plan shows, off with one line saying
  // why when there is no goal or no recipe has macros (fill-input.js).
  const fillWhy = LiftFillInput.offer(goal, recipes);
  const fillOpen = el('button', 'wide ghost', LiftFillInput.TITLE);
  fillOpen.type = 'button';
  fillOpen.id = 'fill-open';
  fillOpen.disabled = !!fillWhy;
  fillOpen.onclick = openFill;
  wrap.appendChild(fillOpen);
  if (fillWhy) {
    const why = el('p', 'muted', fillWhy);
    why.id = 'fill-why';
    fillOpen.setAttribute('aria-describedby', why.id);
    wrap.appendChild(why);
  }

  cookWeek().forEach((day) => {
    const card = el('div', 'card');
    card.appendChild(el('strong', null, dateLabel(day)));
    // The day's calories, protein, carbs and fat, against the goal Home reads
    // (null until one is set), or nothing (plan-day-totals.js).
    LiftPlanTotals.dayLines(plan, day, goal).forEach((text) => card.appendChild(planTotalLine(text)));

    LiftPlanMove.SLOTS.forEach((meal) => {
      const forSlot = plan.filter((m) => m.date === day && m.meal === meal);
      const row = el('div', 'statline planrow');
      row.appendChild(el('span', 'muted', LiftPlanMove.slotLabel(meal)));
      planDropTarget(row, day, meal);

      const right = el('div');
      if (!forSlot.length) {
        const add = el('button', 'chip', t('Add'));
        add.onclick = () => pickRecipe(day, meal);
        right.appendChild(add);
      } else {
        forSlot.forEach((m) => {
          const line = el('div', 'planmeal');
          line.appendChild(el('div', null, m.recipeName));
          // The whole meal: the per-serving snapshot times servings, or the
          // per-gram one times grams for a meal planned by weight -- the
          // figure the day's totals add up.
          const figures = LiftPlanTotals.mealFigures(m);
          if (figures) {
            line.appendChild(el('p', 'muted', `${Math.round(figures.calories)} kcal`));
          }
          if (m.loggedFoodEntryId) {
            line.appendChild(el('span', 'muted', t('Logged')));
          } else if (m.snapshotNutrition) {
            const log = el('button', 'chip', t('Log it'));
            log.onclick = () => logPlannedMeal(m.id);
            line.appendChild(log);
          }
          // Move, and a drag onto any slot: never on a logged meal, which is
          // in the food log on its day (plan-move.js).
          if (LiftPlanMove.canMove(m)) {
            const mv = el('button', 'chip', t('Move'));
            mv.type = 'button';
            mv.setAttribute('aria-label', LiftPlanMove.buttonName(m.recipeName));
            mv.onclick = () => openMovePanel(m.id);
            line.appendChild(mv);
            line.draggable = true;
            line.classList.add('draggable');
            line.addEventListener('dragstart', (e) => {
              e.dataTransfer.setData(LiftPlanMove.DRAG_TYPE, m.id);
              e.dataTransfer.effectAllowed = 'move';
            });
          }
          const rm = el('button', 'chip', t('Remove'));
          rm.onclick = () => {
            plan = plan.filter((x) => x.id !== m.id);
            save(KEY.plan, plan);
            render();
          };
          line.appendChild(rm);
          right.appendChild(line);
        });
      }
      row.appendChild(right);
      card.appendChild(row);
    });

    wrap.appendChild(card);
  });
}

/* ---------------- plan: moving a meal ----------------
 *
 * A planned meal moves to another day or meal two ways: Move, a button on
 * every meal not yet logged, opening a panel with the plan's days and the four
 * meals; and a drag onto any slot of a shown day, which carries only the
 * meal's id under this app's own type. Touch browsers that send no drag
 * events still have Move, and so do the keyboard, a switch and a screen
 * reader. Either way the move is LiftPlanMove.move: day and meal change and
 * nothing else; an occupied slot gains the meal beside what is there; its own
 * slot does nothing. Spec section 20. */
let movingMealId = null;

function moveMeal(id, day, meal) {
  const out = LiftPlanMove.move(plan, id, day, meal);
  if (!out.moved) return false;
  plan = out.plan;
  save(KEY.plan, plan);
  render();
  $('#plan-said').textContent = LiftPlanMove.announcement(out.moved.recipeName, dateLabel(day), meal);
  return true;
}

/* A slot a dragged meal can land on, outlined while one is over it. */
function planDropTarget(row, day, meal) {
  let depth = 0;
  const off = () => { depth = 0; row.classList.remove('droptarget'); };
  row.addEventListener('dragenter', (e) => {
    if (!LiftPlanMove.carriesMeal(e.dataTransfer)) return;
    e.preventDefault();
    depth += 1;
    row.classList.add('droptarget');
  });
  row.addEventListener('dragover', (e) => {
    if (!LiftPlanMove.carriesMeal(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  });
  row.addEventListener('dragleave', () => {
    depth -= 1;
    if (depth <= 0) off();
  });
  row.addEventListener('drop', (e) => {
    const id = LiftPlanMove.droppedId(e.dataTransfer);
    off();
    if (!id) return;
    e.preventDefault();
    moveMeal(id, day, meal);
  });
}

function openMovePanel(id) {
  const m = plan.find((x) => x.id === id);
  if (!m || !LiftPlanMove.canMove(m)) return;
  movingMealId = id;
  $('#move-title').textContent = LiftPlanMove.title(m.recipeName);
  const days = $('#move-day');
  days.innerHTML = '';
  cookWeek().forEach((day) => {
    const option = el('option', null, dateLabel(day));
    option.value = day;
    days.appendChild(option);
  });
  days.value = m.date;
  const meals = $('#move-meal');
  meals.innerHTML = '';
  LiftPlanMove.SLOTS.forEach((meal) => {
    const option = el('option', null, LiftPlanMove.slotLabel(meal));
    option.value = meal;
    meals.appendChild(option);
  });
  meals.value = m.meal;
  syncMoveButton();
  $('#move-panel').classList.remove('hidden');
  $('#move-panel').scrollIntoView({ block: 'nearest' });
  days.focus({ preventScroll: true });
}

/* Move is off until the day or the meal changes. */
function syncMoveButton() {
  const m = plan.find((x) => x.id === movingMealId);
  $('#move-go').disabled = !m || ($('#move-day').value === m.date && $('#move-meal').value === m.meal);
}

function closeMovePanel() {
  movingMealId = null;
  $('#move-panel').classList.add('hidden');
}

$('#move-day').addEventListener('change', syncMoveButton);
$('#move-meal').addEventListener('change', syncMoveButton);
$('#move-cancel').onclick = closeMovePanel;
$('#move-go').onclick = () => {
  const id = movingMealId;
  const day = $('#move-day').value;
  const meal = $('#move-meal').value;
  closeMovePanel();
  moveMeal(id, day, meal);
  // Back to the moved meal's own Move button, wherever it now is.
  const m = plan.find((x) => x.id === id);
  const again = m && [...document.querySelectorAll('#cook-plan .planmeal .chip')]
    .find((b) => b.getAttribute('aria-label') === LiftPlanMove.buttonName(m.recipeName));
  if (again) again.focus({ preventScroll: true });
};

/* ---------------- plan: Fill my week ----------------
 *
 * The sheet over the plan (fill-input.js, the kit's cook/fill-week.js). The
 * settings, then Suggest, then a review the person edits; only "Add N meals
 * to the plan" books anything, all of it in one save. Back drops the
 * suggestions and returns to the settings; Cancel closes. Spec section 19. */
const fill = { slots: [], chip: null, summary: [], suggestions: null, days: [] };

function openFill() {
  fill.slots = LiftFillInput.slots(localStorage);
  fill.chip = null;
  fill.suggestions = null;
  closeMovePanel();
  $('#picker').classList.add('hidden');
  $('#cook-plan').classList.add('hidden');
  $('#fill-panel').classList.remove('hidden');
  renderFill();
  $('#fill-title').focus({ preventScroll: true });
  $('#fill-panel').scrollIntoView({ block: 'start' });
}

function closeFill() {
  fill.suggestions = null;
  $('#fill-panel').classList.add('hidden');
  $('#picker').classList.add('hidden');
  $('#cook-plan').classList.remove('hidden');
  render();
  const again = $('#fill-open');
  if (again) again.focus({ preventScroll: true });
}

function renderFill() {
  const reviewing = fill.suggestions !== null;
  $('#fill-settings').classList.toggle('hidden', reviewing);
  $('#fill-review').classList.toggle('hidden', !reviewing);
  if (reviewing) { renderFillReview(); return; }

  chips($('#fill-slots'), LiftFillWeek.MEAL_WORDS.map((w) => ({ label: LiftPlanMove.slotLabel(w.toUpperCase()), v: w })),
    (i) => fill.slots.includes(i.v),
    (i) => {
      fill.slots = fill.slots.includes(i.v) ? fill.slots.filter((w) => w !== i.v) : [...fill.slots, i.v];
      LiftFillInput.saveSlots(localStorage, fill.slots);
      fill.slots = LiftFillInput.slots(localStorage);
      renderFill();
    });
  // The list's own chips, All first, only when any recipe has a tag.
  const inUse = LiftRecipeTags.chips(recipes.map((r) => r.tags || []));
  fill.chip = LiftRecipeTags.selection(fill.chip, inUse);
  $('#fill-tags-wrap').classList.toggle('hidden', !inUse.length);
  if (inUse.length) {
    chips($('#fill-tags'), [{ label: t('All'), v: null }, ...inUse.map((t) => ({ label: t, v: t }))],
      (i) => i.v === fill.chip,
      (i) => { fill.chip = i.v; renderFill(); });
  }
  $('#fill-suggest').disabled = !fill.slots.length;
}

$('#fill-suggest').onclick = () => {
  const result = LiftFillWeek.suggest(LiftFillInput.request({
    today: todayKey(), days: cookWeek(), slots: fill.slots, goal, chip: fill.chip, recipes, plan,
  }));
  fill.summary = LiftFillWeek.summary(result);
  fill.suggestions = LiftFillInput.fromPicks(result.picks);
  fill.days = LiftFillInput.reviewDays(fill.suggestions);
  renderFill();
  $('#fill-summary').focus({ preventScroll: true });
};

function renderFillReview() {
  const summary = $('#fill-summary');
  summary.innerHTML = '';
  fill.summary.forEach((line) => summary.appendChild(el('p', null, line)));

  const box = $('#fill-days');
  box.innerHTML = '';
  fill.days.forEach((day) => {
    const card = el('div', 'fillday');
    const label = dateLabel(day);
    card.appendChild(el('strong', null, label));
    LiftFillInput.dayLines(plan, day, fill.suggestions, recipeById, goal)
      .forEach((text) => card.appendChild(planTotalLine(text)));
    LiftPlanMove.SLOTS.forEach((meal) => {
      const planned = plan.filter((m) => m.date === day && m.meal === meal);
      const suggested = fill.suggestions.filter((x) => x.day === day && x.meal === meal);
      if (!planned.length && !suggested.length) return;
      const row = el('div', 'statline planrow');
      row.appendChild(el('span', 'muted', LiftPlanMove.slotLabel(meal)));
      const right = el('div');
      planned.forEach((m) => right.appendChild(el('div', 'planmeal muted', `${LiftFillInput.ALREADY} ${m.recipeName}`)));
      suggested.forEach((x) => {
        const r = recipeById(x.recipeId);
        if (!r) return;
        const line = el('div', 'planmeal');
        line.appendChild(el('div', null, r.name));
        const servings = el('select', 'fillservings');
        servings.setAttribute('aria-label', LiftFillInput.servingsName(r.name));
        LiftFillInput.servingOptions(x.servings).forEach((v) => {
          const option = el('option', null, servingsLabel(v));
          option.value = String(v);
          servings.appendChild(option);
        });
        servings.value = String(x.servings);
        servings.onchange = () => { x.servings = parseFloat(servings.value); renderFillReview(); refocus(servings); };
        line.appendChild(servings);
        const change = el('button', 'chip', t('Change'));
        change.type = 'button';
        change.setAttribute('aria-label', LiftFillInput.changeName(label, meal));
        change.onclick = () => pickRecipe(day, meal, (picked, n) => {
          x.recipeId = picked.id;
          x.servings = n;
          renderFillReview();
          refocus(change);
        });
        line.appendChild(change);
        const rm = el('button', 'chip', t('Remove'));
        rm.type = 'button';
        rm.setAttribute('aria-label', LiftFillInput.removeName(r.name));
        rm.onclick = () => {
          fill.suggestions = fill.suggestions.filter((y) => y !== x);
          renderFillReview();
          $('#fill-summary').focus({ preventScroll: true });
        };
        line.appendChild(rm);
        right.appendChild(line);
      });
      row.appendChild(right);
      card.appendChild(row);
    });
    box.appendChild(card);
  });

  const left = fill.suggestions.filter((x) => recipeById(x.recipeId)).length;
  $('#fill-add').textContent = LiftFillInput.addLabel(left);
  $('#fill-add').classList.toggle('hidden', !left);
}

/* After a redraw, focus goes back to the control of the same name. */
function refocus(was) {
  const name = was.getAttribute('aria-label');
  const now = [...document.querySelectorAll('#fill-days [aria-label]')].find((n) => n.getAttribute('aria-label') === name);
  if (now) now.focus({ preventScroll: true });
}

$('#fill-add').onclick = () => {
  if (!fill.suggestions || !fill.suggestions.length) return;
  plan = LiftFillInput.book(plan, fill.suggestions, recipeById, uid);
  save(KEY.plan, plan);
  closeFill();
};
$('#fill-back').onclick = () => {
  fill.suggestions = null;
  $('#picker').classList.add('hidden');
  renderFill();
  $('#fill-suggest').focus({ preventScroll: true });
};
$('#fill-cancel').onclick = closeFill;
$('#fill-close').onclick = closeFill;

/* Two browser dialogs to place one dinner was the roughest edge in here. This
 * is the same choice made in the page, where the servings you pick are
 * reflected in the calories on every row before you commit to one. */
function pickRecipe(day, meal, onPick = (r, servings) => placeMeal(r, day, meal, servings)) {
  const panel = $('#picker');
  $('#picker-title').textContent =
    `${dateLabel(day)} · ${meal.charAt(0) + meal.slice(1).toLowerCase()}`;
  $('#picker-servings').value = '1';
  panel.classList.remove('hidden');
  panel.scrollIntoView({ block: 'nearest' });

  const draw = () => {
    const servings = parseFloat($('#picker-servings').value) || 1;
    const list = $('#picker-list');
    list.innerHTML = '';
    [...recipes].sort((a, b) => a.name.localeCompare(b.name)).forEach((r) => {
      const row = el('button', 'chip wide');
      const n = r.nutritionPerServing;
      row.textContent = n ? `${r.name} — ${Math.round(n.calories * servings)} kcal` : r.name;
      row.onclick = () => {
        panel.classList.add('hidden');
        onPick(r, servings);
      };
      list.appendChild(row);
    });
  };

  $('#picker-servings').oninput = draw;
  draw();
}

$('#picker-cancel').onclick = () => $('#picker').classList.add('hidden');

function placeMeal(recipe, day, meal, servings) {
  plan.push({
    id: uid(),
    recipeId: recipe.id,
    recipeName: recipe.name,
    date: day,
    meal,
    servings,
    // Per serving, never pre-scaled. Same invariant as every other client.
    snapshotNutrition: recipe.nutritionPerServing,
    loggedFoodEntryId: null,
  });
  save(KEY.plan, plan);
  render();
}

/* Writes the log entry, then records that it happened.
 *
 * The order matters: loggedFoodEntryId is the only thing stopping a second tap
 * logging the same dinner twice, so it is set from the entry that actually
 * exists rather than optimistically beforehand. */
function logPlannedMeal(id) {
  const m = plan.find((x) => x.id === id);
  if (!m || m.loggedFoodEntryId || !m.snapshotNutrition) return;

  const n = m.snapshotNutrition;
  // A snapshot missing a macro rounded to NaN, which JSON stores as null in a
  // field every reader treats as a number -- LIFT Android crashed restoring it.
  // That includes a recipe's unknown fiber: the food log holds fiber as a whole
  // number and its day total is a plain sum, so unknown logs as 0, as LIFT
  // Android's PlannedMeal.loggedFiber and LIFT iPhone's day total both read it.
  const whole = (v) => (Number.isFinite(v) ? Math.round(v) : 0);
  const entry = {
    id: uid(),
    name: m.recipeName,
    // Food entries store macros per serving and multiply by servings, so the
    // per-serving snapshot passes through unscaled.
    servings: m.servings,
    calories: whole(n.calories),
    proteinG: whole(n.proteinG),
    fatG: whole(n.fatG),
    carbsG: whole(n.carbsG),
    fiberG: whole(n.fiberG),
    date: m.date,
    loggedAt: Date.now(),
    meal: m.meal,
  };
  // Per serving like the macros, rounded to what is stored everywhere else,
  // and only the ones the recipe actually knows.
  LiftNutrients.assign(entry, LiftNutrients.scaled(n, 1));
  food.push(entry);
  save(KEY.food, food);

  plan = plan.map((x) => (x.id === id ? { ...x, loggedFoodEntryId: entry.id } : x));
  save(KEY.plan, plan);
  render();
}

/* Which line's note field is open, by its tick key; null when none. */
let shoppingNoteOpen = null;

function saveShopping() {
  save(KEY.shoppingItems, shoppingItems);
  save(KEY.shoppingNotes, shoppingNotes);
  save(KEY.shopping, shoppingTicks);
}

/* Redraws the list and puts a keyboard user back where they were: the
 * element in the line with this tick key that matches `selector`, or the Add
 * field when the line is gone. */
function renderShoppingKeepingFocus(tick, selector) {
  render();
  const wrap = $('#cook-shopping');
  const line = [...wrap.querySelectorAll('.shopitem')].find((n) => n.dataset.key === tick);
  const target = (line && line.querySelector(selector)) || $('#shop-add-text');
  if (target) target.focus({ preventScroll: true });
}

function renderShopping() {
  const wrap = $('#cook-shopping');
  wrap.innerHTML = '';

  // "Add an item": typed text, nothing parsed -- "2 lb chicken" is just the
  // words. An empty field adds nothing.
  const form = el('form', 'card shopadd');
  const field = el('input');
  field.type = 'text';
  field.id = 'shop-add-text';
  field.placeholder = t('Add an item');
  field.setAttribute('aria-label', t('Add an item'));
  field.autocomplete = 'off';
  form.appendChild(field);
  const addButton = el('button', null, t('Add'));
  addButton.type = 'submit';
  form.appendChild(addButton);
  form.onsubmit = (e) => {
    e.preventDefault();
    const item = LiftShopping.newItem(field.value, Date.now(), uid());
    if (item) {
      shoppingItems = [...shoppingItems, item];
      saveShopping();
      render();
    }
    $('#shop-add-text').focus({ preventScroll: true });
  };
  wrap.appendChild(form);

  // Only what is still ahead. A list that keeps yesterday's shopping on it
  // stops being a list you trust.
  const today = todayKey();
  const week = cookWeek();
  const upcoming = plan.filter((m) => m.date >= today && m.date <= week[week.length - 1]);
  // Each line carries its aisle (shopping.js): a derived one from the plan's
  // parsed item, an added one from its text through the same parser.
  const rows = LiftShopping.rows(buildShoppingList(upcoming), shoppingItems, shoppingNotes, shoppingTicks,
    parseIngredient);
  const grouped = LiftShopping.groupsByAisle(localStorage);

  if (!rows.length) {
    wrap.appendChild(el('p', 'muted',
      t('Nothing planned for the next week, so there is nothing to buy yet.')));
    return;
  }

  // Share and Print: the list as text, the order and ticks the screen shows,
  // notes included (shopping.js listText, the kit's words).
  const out = el('div', 'shopout');
  const share = el('button', 'ghost', t('Share'));
  share.type = 'button';
  share.setAttribute('aria-label', t('Share the shopping list'));
  share.onclick = () => shareText(LiftShopping.listText(rows, grouped), share);
  const print = el('button', 'ghost', t('Print'));
  print.type = 'button';
  print.setAttribute('aria-label', t('Print the shopping list'));
  print.onclick = () => printText(LiftShopping.listText(rows, grouped));
  out.appendChild(share);
  out.appendChild(print);
  wrap.appendChild(out);

  // "Group by aisle": on unless this device turned it off. Not in a backup:
  // it is how this screen reads, not something you planned.
  const groupSwitch = switchRow(t('Group by aisle'), grouped, (on) => {
    try { localStorage.setItem(LiftShopping.GROUP_KEY, on ? 'true' : 'false'); } catch (e) { /* this visit only */ }
    render();
    const box = $('#shop-group-switch');
    if (box) box.focus({ preventScroll: true });
  });
  groupSwitch.classList.add('shopgroup');
  groupSwitch.querySelector('input').id = 'shop-group-switch';
  wrap.appendChild(groupSwitch);

  // Each line's checkbox is in a label, the way Coach's road picks are: a tap
  // on the words ticks it, a keyboard reaches it, and a screen reader hears
  // ticked or not -- which a strike-through alone never said. Note and Remove
  // sit outside the label, because a label holds one control.
  const drawRow = (row) => {
    const card = el('div', 'card shopitem');
    card.dataset.key = row.tick;
    const label = el('label', 'shoprow');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = row.checked;
    label.appendChild(box);

    const text = el('div', 'shoptext');
    const name = el('div', null, row.name);
    if (row.checked) name.style.textDecoration = 'line-through';
    text.appendChild(name);
    if (Object.keys(row.amounts).length) text.appendChild(el('div', 'muted', amountsLabel(row.amounts)));
    // Ingredients that never parsed, verbatim, so nothing silently drops off
    // the list you shop from.
    row.unparsed.forEach((raw) => text.appendChild(el('div', 'muted', raw)));
    const noteLine = el('div', row.note ? 'muted shopnote' : 'muted shopnote hidden', row.note || '');
    text.appendChild(noteLine);
    label.appendChild(text);
    card.appendChild(label);

    box.onchange = () => {
      shoppingTicks = box.checked
        ? [...shoppingTicks, row.tick]
        : shoppingTicks.filter((k) => k !== row.tick);
      saveShopping();
      const hadFocus = document.activeElement === box;
      if (hadFocus) renderShoppingKeepingFocus(row.tick, 'input[type=checkbox]');
      else render();
    };

    const actions = el('div', 'shopactions');
    const editing = shoppingNoteOpen === row.tick;
    const noteButton = el('button', 'ghost shopnotebtn', t('Note'));
    noteButton.type = 'button';
    noteButton.setAttribute('aria-label', t('Note on {name}', { name: row.name }));
    noteButton.setAttribute('aria-expanded', String(editing));
    noteButton.onclick = () => {
      shoppingNoteOpen = editing ? null : row.tick;
      renderShoppingKeepingFocus(row.tick, editing ? '.shopnotebtn' : '.shopnotefield');
    };
    actions.appendChild(noteButton);
    if (row.kind === 'added') {
      const remove = el('button', 'ghost', t('Remove'));
      remove.type = 'button';
      remove.setAttribute('aria-label', t('Remove {name}', { name: row.name }));
      remove.onclick = () => {
        ({ items: shoppingItems, ticks: shoppingTicks } = LiftShopping.removeItem(shoppingItems, shoppingTicks, row.id));
        if (shoppingNoteOpen === row.tick) shoppingNoteOpen = null;
        saveShopping();
        renderShoppingKeepingFocus(null, null);
      };
      actions.appendChild(remove);
    }
    card.appendChild(actions);

    // The note field. Enter saves and closes it, Escape closes it, and
    // leaving it saves what is there, in place, so a tap elsewhere is never
    // lost. A note saved empty is removed.
    if (editing) {
      const noteField = el('input', 'shopnotefield');
      noteField.type = 'text';
      noteField.placeholder = t('Add a note');
      noteField.setAttribute('aria-label', t('Note on {name}', { name: row.name }));
      noteField.value = row.note || '';
      const keep = () => {
        if (row.kind === 'added') shoppingItems = LiftShopping.setItemNote(shoppingItems, row.id, noteField.value);
        else shoppingNotes = LiftShopping.setNote(shoppingNotes, row.tick, noteField.value);
        saveShopping();
        const said = noteField.value.trim();
        noteLine.textContent = said;
        noteLine.classList.toggle('hidden', !said);
      };
      let closing = false;
      noteField.onkeydown = (e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        closing = true;
        if (e.key === 'Enter') keep();
        shoppingNoteOpen = null;
        renderShoppingKeepingFocus(row.tick, '.shopnotebtn');
      };
      noteField.onblur = () => { if (!closing) keep(); };
      card.appendChild(noteField);
    }
    wrap.appendChild(card);
  };

  // Grouped, each aisle with a line gets its heading and its lines in the
  // list's own order; an empty aisle shows nothing. Flat, the list as it was.
  if (grouped) {
    LiftShopping.byAisle(rows).forEach((section) => {
      wrap.appendChild(el('h2', 'aislehead', section.heading));
      section.rows.forEach(drawRow);
    });
  } else {
    rows.forEach(drawRow);
  }

  if (shoppingTicks.length) {
    const clear = el('button', 'wide ghost', t('Clear ticks'));
    clear.setAttribute('aria-describedby', 'shop-clear-note');
    clear.onclick = () => {
      ({ items: shoppingItems, ticks: shoppingTicks } = LiftShopping.clearTicks(shoppingItems, shoppingTicks));
      saveShopping();
      render();
    };
    wrap.appendChild(clear);
    const foot = el('p', 'muted shopfoot', t('Ticked items you added are removed.'));
    foot.id = 'shop-clear-note';
    wrap.appendChild(foot);
  }
}

/* ---------------- COOK: cook mode ----------------
 *
 * A recipe one step at a time, in large type, with the screen held on. The
 * rules are cook-mode.js's, the kit's bytes (LiftCookMode): blank steps
 * dropped, "Step n of m", Next stopping at the last step, the servings
 * stepper (by 1, never under 1, starting at the recipe's own servings, 0 or
 * missing read as 1) and the scaled ingredient lines. Numbers inside a step's
 * text never scale; the Ingredients panel's lines do.
 *
 * The screen hold is not cook-mode.js's own holder: LIFT web already holds the
 * screen for a recording and a live session, and one lock with one owner
 * (syncScreenHold, wantsScreen) is how none of the three lets go of another's.
 * The browser drops the lock when the page is hidden; the visibilitychange
 * listener takes it back while Cook mode is still open. */

function openCookMode(id) {
  const r = recipeById(id);
  if (!r) return;
  cookMode = { recipeId: id, state: LiftCookMode.create(r.steps || [], r.servings) };
  $('#cm-title').textContent = r.name;
  $('#cm-ingredients').classList.add('hidden');
  $('#cm-ing-toggle').setAttribute('aria-expanded', 'false');
  openModal($('#cook-mode'), $('#cm-title'));
  renderCookMode();
  syncScreenHold();
}

function closeCookMode() {
  if (!cookMode) return;
  closeModal($('#cook-mode'));
  cookMode = null;
  syncScreenHold();
}

function renderCookMode() {
  if (!cookMode) return;
  const r = recipeById(cookMode.recipeId);
  const s = cookMode.state;
  const has = LiftCookMode.hasSteps(s);
  // cook-mode.js is the kit's bytes: its label and empty step are said here.
  $('#cm-label').textContent = has ? t('Step {n} of {total}', { n: s.index + 1, total: s.steps.length }) : '';
  $('#cm-step').textContent = has ? LiftCookMode.step(s) : t(LiftCookMode.NO_STEPS);
  $('#cm-nav').classList.toggle('hidden', !has);
  $('#cm-edit').classList.toggle('hidden', has);
  $('#cm-back').disabled = !LiftCookMode.canGoBack(s);
  $('#cm-next').disabled = !LiftCookMode.canGoNext(s);

  $('#cm-servings').textContent = servingsLabel(s.servings);
  $('#cm-fewer').disabled = s.servings <= 1;
  const list = $('#cm-lines');
  list.innerHTML = '';
  LiftCookMode.ingredientLines(s, (r && r.ingredients) || []).forEach((line) => {
    list.appendChild(el('li', null, line));
  });
}

function cookModeStep(move) {
  if (!cookMode) return;
  cookMode.state = move(cookMode.state);
  renderCookMode();
}

$('#cm-back').onclick = () => cookModeStep(LiftCookMode.back);
$('#cm-next').onclick = () => cookModeStep(LiftCookMode.next);
$('#cm-fewer').onclick = () => cookModeStep((s) => LiftCookMode.stepServings(s, -1));
$('#cm-more').onclick = () => cookModeStep((s) => LiftCookMode.stepServings(s, 1));
$('#cm-close').onclick = () => closeCookMode();
$('#cm-ing-toggle').onclick = () => {
  const panel = $('#cm-ingredients');
  const opening = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !opening);
  $('#cm-ing-toggle').setAttribute('aria-expanded', String(opening));
};
// No steps yet: Edit opens the recipe's own form, where Method is.
$('#cm-edit').onclick = () => {
  const id = cookMode && cookMode.recipeId;
  closeCookMode();
  if (id) openRecipeForm(id);
};

// The keyboard pages: left and right arrows, and Escape closes. Not while
// typing somewhere, though nothing in the overlay takes text.
document.addEventListener('keydown', (ev) => {
  if (!cookModeOpen()) return;
  if (ev.key === 'Escape') { ev.preventDefault(); closeCookMode(); return; }
  if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
  if (ev.key === 'ArrowRight') { ev.preventDefault(); cookModeStep(LiftCookMode.next); }
  else if (ev.key === 'ArrowLeft') { ev.preventDefault(); cookModeStep(LiftCookMode.back); }
});

// A swipe across the step pages too, on a touch screen: mostly sideways and
// at least 60px, so scrolling a long step never turns the page.
(() => {
  let from = null;
  const page = $('#cm-step');
  page.addEventListener('touchstart', (ev) => {
    const touch = ev.changedTouches[0];
    from = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  page.addEventListener('touchend', (ev) => {
    if (!from) return;
    const touch = ev.changedTouches[0];
    const dx = touch.clientX - from.x, dy = touch.clientY - from.y;
    from = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    cookModeStep(dx < 0 ? LiftCookMode.next : LiftCookMode.back);
  }, { passive: true });
})();

/* ---------------- COOK: dough ----------------
 *
 * Baker's percentages from a piece count and a piece weight. The maths, the
 * table's rounding and every word are dough.js's, the kit's shared rules, so
 * this build says what LIFT iPhone and Coach say for the same dough. The state
 * is in memory only and starts at Neapolitan's defaults: it is a calculator,
 * and nothing is kept until Save as recipe makes an ordinary recipe.
 *
 * Weights are held in grams and shown in the recipe weight unit (the
 * person's grams-or-ounces preference, the recipe form's chips), so switching
 * converts the shown number and never relabels it. Percentages edited by hand
 * replace only the fields edited; the rest still follow the style. */
const doughState = (() => {
  const style = DOUGH_STYLES[0];
  return {
    style: style.id,
    pieces: style.defaultPieces,
    pieceGrams: style.defaultPieceGrams,
    diameter: style.defaultDiameter,
    yeastType: 'instant',
    fermentation: 'sameDay',
    overrides: {},
  };
})();

const DOUGH_PERCENT_FIELDS = ['hydration', 'salt', 'yeast', 'oil', 'sugar'];

/* The input dough.js reads. Untouched, percents is null and the style's own
 * figures are used exactly; with any field edited, all five are given. */
function doughInput() {
  const input = {
    style: doughState.style,
    pieces: doughState.pieces,
    pieceGrams: doughState.pieceGrams,
    yeastType: doughState.yeastType,
    fermentation: doughState.fermentation,
    percents: null,
  };
  if (Object.keys(doughState.overrides).length) {
    input.percents = { ...doughEffectivePercents(input), ...doughState.overrides };
  }
  return input;
}

/* A field the person is typing in is left alone: rewriting it mid-word would
 * move the caret and undo what they typed. */
function setDoughField(selector, text) {
  const field = $(selector);
  if (document.activeElement !== field) field.value = text;
}

const doughWeightText = () => (servingUnitKey() === 'oz'
  ? doughRoundText(doughOuncesFromGrams(doughState.pieceGrams), 2)
  : doughRoundText(doughState.pieceGrams, 2));

/* A new yeast type or fermentation keeps edited water, salt, oil and sugar
 * and puts the yeast back to the style's figure for the new choice
 * (dough.js's doughYeastChanged, the rule every build follows). */
function pickDoughYeast(yeastType, fermentation) {
  const before = doughInput().percents;
  doughState.yeastType = yeastType;
  doughState.fermentation = fermentation;
  const after = doughYeastChanged(before, doughInput());
  if (after) doughState.overrides = { ...doughState.overrides, yeast: after.yeast };
  renderDough();
}

function renderDough() {
  const style = doughById(DOUGH_STYLES, doughState.style);
  const unit = servingUnitKey();

  chips($('#dough-style'), DOUGH_STYLES.map((x) => ({ label: t(x.name), v: x.id })),
    (i) => i.v === doughState.style,
    (i) => {
      // A style seeds everything, as picking it on the iPhone does.
      const next = doughById(DOUGH_STYLES, i.v);
      Object.assign(doughState, {
        style: next.id,
        pieces: next.defaultPieces,
        pieceGrams: next.defaultPieceGrams,
        diameter: next.defaultDiameter,
        overrides: {},
      });
      renderDough();
    });

  chips($('#dough-unit'),
    [{ label: t('Grams'), u: 'grams' }, { label: t('Ounces'), u: 'ounces' }],
    (i) => i.u === (settings.servingUnit || 'grams'),
    (i) => {
      settings.servingUnit = i.u;
      save(KEY.settings, settings);
      renderDough();
    });

  $('#dough-diameter-wrap').classList.toggle('hidden', !style.pizza);
  if (style.pizza) {
    chips($('#dough-diameter'), DOUGH_DIAMETERS.map((d) => ({ label: `${d} in`, d })),
      (i) => i.d === doughState.diameter,
      (i) => {
        doughState.diameter = i.d;
        doughState.pieceGrams = doughSuggestedPieceGrams(style, i.d);
        renderDough();
      });
  }

  chips($('#dough-yeast'), DOUGH_YEAST_TYPES.map((y) => ({ label: t(y.name), v: y.id })),
    (i) => i.v === doughState.yeastType,
    (i) => pickDoughYeast(i.v, doughState.fermentation));

  chips($('#dough-ferment'), DOUGH_FERMENTATIONS.map((f) => ({ label: t(f.name), v: f.id })),
    (i) => i.v === doughState.fermentation,
    (i) => pickDoughYeast(doughState.yeastType, i.v));

  setDoughField('#dough-pieces', String(doughState.pieces));
  setDoughField('#dough-weight', doughWeightText());
  $('#dough-weight-label').textContent = t('Piece weight ({unit})', { unit });

  renderDoughResult();
}

/* What follows from the inputs: the percentage fields, the summary, the table.
 * Typing calls this alone, so the chips are not redrawn under the caret. */
function renderDoughResult() {
  const input = doughInput();
  const unit = servingUnitKey();
  const percents = doughEffectivePercents(input);

  DOUGH_PERCENT_FIELDS.forEach((field) => {
    setDoughField(`#dough-p-${field}`, doughRoundText(percents[field], 5));
  });
  $('#dough-reset').classList.toggle('hidden', !Object.keys(doughState.overrides).length);

  $('#dough-summary').textContent = doughSummary(input, unit);
  const body = $('#dough-rows');
  body.innerHTML = '';
  doughRows(input).forEach((r) => {
    const tr = el('tr');
    tr.appendChild(el('th', null, r.name)).scope = 'row';
    tr.appendChild(el('td', null, doughAmountText(r.grams, unit, r.isYeast)));
    tr.appendChild(el('td', null, doughPercentText(r.percent, r.isYeast)));
    body.appendChild(tr);
  });
  $('#dough-ferment-line').textContent = t(doughById(DOUGH_FERMENTATIONS, input.fermentation).line);
}

/* Pieces are a whole number from 1 to 24 and a weight is above zero. Anything
 * else typed leaves the last good figure in the table, and the field shows
 * that figure again when it is left. */
$('#dough-pieces').addEventListener('input', (e) => {
  const n = Number(e.target.value);
  if (!Number.isInteger(n) || n < 1 || n > DOUGH_MAX_PIECES) return;
  doughState.pieces = n;
  renderDoughResult();
});
$('#dough-pieces').addEventListener('change', (e) => { e.target.value = String(doughState.pieces); });

$('#dough-weight').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (e.target.value.trim() === '' || !Number.isFinite(v) || v <= 0) return;
  doughState.pieceGrams = servingUnitKey() === 'oz' ? doughGramsFromOunces(v) : v;
  // A weight typed by hand is no longer the diameter's suggestion.
  if (doughState.diameter != null) {
    doughState.diameter = null;
    renderDough();
  } else {
    renderDoughResult();
  }
});
$('#dough-weight').addEventListener('change', (e) => { e.target.value = doughWeightText(); });

DOUGH_PERCENT_FIELDS.forEach((field) => {
  const input = $(`#dough-p-${field}`);
  input.addEventListener('input', () => {
    doughState.overrides[field] = doughPercentFromField(input.value);
    renderDoughResult();
  });
  // A blank field reads as 0, and says so once it is left.
  input.addEventListener('change', () => {
    input.value = doughRoundText(doughEffectivePercents(doughInput())[field], 5);
  });
});

$('#dough-reset').onclick = () => {
  doughState.overrides = {};
  renderDough();
};

$('#dough-share').onclick = () => shareText(doughText(doughInput(), servingUnitKey()), $('#dough-share'));
$('#dough-print').onclick = () => printText(doughText(doughInput(), servingUnitKey()));

/* Save as recipe goes through storeRecipe, the recipe form's own Save, so
 * every line is read by parseIngredient as a typed line is. Then the form
 * opens on it, where the flour can be looked up and costed: the dough carries
 * no nutrition of its own, and no flour is assumed. */
$('#dough-save').onclick = () => {
  const input = doughInput();
  const id = storeRecipe({
    name: doughRecipeTitle(input, servingUnitKey()),
    servings: input.pieces,
    steps: doughSteps(input),
    nutritionPerServing: null,
    totalWeightGrams: doughTotalGrams(input),
  }, doughRecipeLines(input).join('\n'), null);
  cookSection = 'recipes';
  $('#recipe-search').value = '';
  render();
  openRecipeForm(id);
};

/* ---------------- incoming plan ----------------
 *
 * A coach builds a week in Coach and sends it as a link. The plan rides in the
 * fragment — the part after '#', which browsers never transmit — so it goes
 * from their browser, through mail, to this one, and dugcanlift.com never sees
 * it. Same trip a log makes, in the opposite direction.
 *
 * PLAN-FORMAT.md documents the shape.
 */

const planB64urlToBytes = (s) => {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function planInflate(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(t('This browser is too old to open plan links. Safari 16.4, '
                  + 'Chrome 103 or anything newer will work.'));
  }
  const stream = new Blob([bytes]).stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

async function decodeIncomingPlan(hash) {
  const frag = String(hash || '').replace(/^#/, '').trim();
  const match = frag.match(/^(\d+)([zu])([A-Za-z0-9_-]+)$/);
  if (!match) return null;
  if (Number(match[1]) !== 1) {
    throw new Error(t('That plan was made by a newer version of Coach. Reload this page to update.'));
  }
  const bytes = planB64urlToBytes(match[3]);
  const json = match[2] === 'z' ? await planInflate(bytes) : new TextDecoder().decode(bytes);
  const payload = JSON.parse(json);
  return payload && payload.t === 'plan' ? payload : null;
}

/* Turns a decoded payload into recipes and planned meals.
 *
 * Recipes are matched by name so a coach sending next week's plan does not
 * leave you with two copies of the same chilli. */
function importPlan(payload) {
  const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  const ids = [];

  (payload.r || []).forEach((raw) => {
    const name = raw.n || 'Untitled recipe';
    const existing = recipes.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase());
    // u is [kcal, protein, carbs, fat, fiber] per serving, and is absent
    // entirely when the coach did not know the macros. Absent stays unknown —
    // it must not become a zero-calorie dinner in the day's total. u[4] is
    // taken as sent (nutrients.js planNutrition).
    const nutrition = LiftNutrients.planNutrition(raw.u);
    // ux is [saturatedFatG, sugarG, sodiumMg] per serving, trailing nulls
    // trimmed. It rides on the macros: a plan that sent ux with no u has
    // nowhere to put it, for the reason the recipe form gives.
    if (nutrition) LiftNutrients.assign(nutrition, LiftNutrients.parseRow(raw.ux));

    const body = {
      name,
      servings: raw.s > 0 ? raw.s : 1,
      ingredients: (raw.i || []).map(parseIngredient),
      steps: raw.t || [],
      nutritionPerServing: nutrition,
      fromCoach: payload.n || true,
    };

    if (existing) {
      Object.assign(existing, body);
      ids.push(existing.id);
    } else {
      const fresh = { id: uid(), importedAt: Date.now(), ...body };
      recipes.push(fresh);
      ids.push(fresh.id);
    }
  });

  let added = 0;
  (payload.m || []).forEach((m) => {
    const recipeId = ids[m.x];
    if (!recipeId) return;
    const recipe = recipes.find((r) => r.id === recipeId);
    const meal = MEALS[m.s] || 'DINNER';
    // Replace whatever was in that slot rather than stacking a second dinner
    // on top of it — a plan is the coach's answer for that meal.
    plan = plan.filter((p) => !(p.date === m.d && p.meal === meal && !p.loggedFoodEntryId));
    plan.push({
      id: uid(),
      recipeId,
      recipeName: recipe ? recipe.name : 'Recipe',
      date: m.d,
      meal,
      servings: m.q > 0 ? m.q : 1,
      // Per serving, never pre-scaled. Same invariant as every other client.
      snapshotNutrition: recipe ? recipe.nutritionPerServing : null,
      loggedFoodEntryId: null,
      fromCoach: payload.n || true,
    });
    added++;
  });

  save(KEY.recipes, recipes);
  save(KEY.plan, plan);
  return added;
}

/* Takes in a coach's road picks.
 *
 * `rf` is a flat list of Road Food item ids and replaces whatever was stored,
 * whole -- it is the coach's current answer. A plan with no `rf` says nothing
 * about picks rather than retracting them: that is what every older Coach and
 * every "here is a recipe" send also looks like. Clearing is done on the Road
 * Food screen, on this phone.
 *
 * Nothing is checked against road-food.json here. An id this build does not
 * have is skipped where the list is drawn, so a file that gains the item back
 * shows the pick again rather than having thrown it away on arrival. */
function importRoadPicks(payload) {
  const ids = (Array.isArray(payload.rf) ? payload.rf : [])
    .filter((id) => typeof id === 'string' && id.trim())
    .map((id) => id.trim());
  const unique = [...new Set(ids)];
  if (!unique.length) return 0;
  roadPicks = {
    ids: unique,
    from: typeof payload.n === 'string' ? payload.n : '',
    at: Date.now(),
  };
  save(KEY.roadPicks, roadPicks);
  return unique.length;
}

/* Takes in the training half of a plan.
 *
 * A prescribed session replaces whatever the coach previously sent for that
 * day, but never touches a workout already logged — the plan is the coach's
 * answer for the day, and the log is yours. */
function importTraining(payload) {
  const incoming = payload.w || [];
  if (!incoming.length) return 0;

  // `g` groups adjacent exercises into a superset or circuit. Adjacency makes
  // the group, not the number, so it is read across the whole workout rather
  // than exercise by exercise: a run of two or more neighbours sharing a
  // positive integer is one group, stored renumbered 1, 2, 3..., and a group of
  // one -- or a `g` that is 0, a fraction, a negative or a string -- is an
  // ordinary exercise. See set-types.js.
  const toTemplate = (raw) => {
    const groups = LiftSetTypes.decodeGroups(raw.e);
    return {
      name: raw.n || 'Session',
      exercises: (raw.e || []).map((exercise, i) => ({
        name: exercise.n || 'Exercise',
        equipment: exercise.q || '',
        note: exercise.c || '',
        // `b: 1` is each side: every set is done on both. Absent (or anything
        // else) is today's meaning.
        ...(Number(exercise.b) === 1 ? { eachSide: true } : {}),
        ...(groups[i] != null ? { group: groups[i] } : {}),
        // [weightLb, reps, rpe, durationSec, distanceMeters, flags], only
        // trailing nulls trimmed by the sender. Missing is unprescribed, not
        // zero. flags bits 1-2 name a side and bits 3-4 a kind, both masked,
        // never compared; no sixth position, or 0 or 3 in those bits, is a
        // straight set on both sides. A first set that says drop or
        // rest-pause has nothing before it to follow, and reads as straight.
        sets: (exercise.s || []).map((tuple, n) => {
          const set = {
            weightLb: tuple[0] ?? null,
            reps: tuple[1] ?? null,
            rpe: tuple[2] ?? null,
            durationSec: tuple[3] ?? null,
            distanceMeters: tuple[4] ?? null,
          };
          const side = LiftSides.sideFromFlags(tuple[5]);
          if (side) set.side = side;
          const kind = n > 0 ? LiftSetTypes.kindFromFlags(tuple[5]) : null;
          if (kind) set.kind = kind;
          return set;
        }),
      })),
    };
  };

  // An each-side exercise turns on "Left and right separately" for that lift
  // when the plan is accepted, if it is not on already. The lifter can turn it
  // back off; that choice is theirs from then on.
  incoming.forEach((raw) => (raw.e || []).forEach((exercise) => {
    if (Number(exercise.b) === 1) {
      setPerSide({ name: exercise.n || 'Exercise', equipment: exercise.q || '' }, true);
    }
  }));

  // Workouts with no day booked for them are a library send: file them for
  // later rather than inventing a date the coach did not choose.
  if (!(payload.k || []).length) {
    incoming.forEach((raw) => {
      const body = toTemplate(raw);
      const existing = templates.find(
        (t) => t.name.trim().toLowerCase() === body.name.trim().toLowerCase());
      if (existing) Object.assign(existing, body);
      else templates.push({ id: uid(), fromCoach: payload.n || true, ...body });
    });
    save(KEY.templates, templates);
    return incoming.length;
  }

  let added = 0;
  (payload.k || []).forEach((slot) => {
    const template = incoming[slot.x];
    if (!template) return;

    training = training.filter((t) => t.date !== slot.d);
    training.push({
      id: uid(),
      date: slot.d,
      fromCoach: payload.n || true,
      startedSessionId: null,
      ...toTemplate(template),
    });
    added++;
  });

  save(KEY.training, training);
  return added;
}

const prescribedFor = (day) => training.filter((t) => t.date === day);

/* Opens a logged workout pre-filled with what was asked for.
 *
 * The prescription is copied in as ordinary sets so they can be edited: what
 * gets logged has to be what happened, and a session nobody can correct would
 * either be a lie or go unlogged. */
function startPrescribed(prescription) {
  const session = {
    id: uid(),
    date: prescription.date,
    name: prescription.name,
    note: '',
    startedAt: Date.now(),
    exercises: prescription.exercises.map((exercise) => ({
      id: uid(),
      name: exercise.name,
      equipment: exercise.equipment,
      note: exercise.note || '',
      // A prescription with sides in it is kept on the exercise, so the header
      // can count against it ("L 0/3 · R 0/3") and Add set can offer the side
      // and the numbers of the next set it asks for. Its sided sets are logged
      // one at a time, as they are done, rather than pre-filled: a pre-filled
      // left set is a claim nobody made yet. Two-sided sets of an exercise
      // that is not each side are copied in as they always were.
      ...(LiftSides.prescribesSides(exercise.sets, exercise.eachSide) ? {
        prescribed: exercise.sets.map((set) => ({ ...set })),
        ...(exercise.eachSide ? { eachSide: true } : {}),
      } : {}),
      // A superset or circuit stays one on the day, so the session can label
      // it "Superset A" as the card above it did. See set-types.js.
      ...(LiftSetTypes.groupOf(exercise) != null ? { group: exercise.group } : {}),
      sets: exercise.sets.filter((set) => !exercise.eachSide && !LiftSides.of(set)).map((set) => {
        const copy = { id: uid() };
        // Only fields the coach actually prescribed. An unprescribed weight
        // must stay blank rather than arriving as a zero to be deleted.
        if (set.weightLb != null) copy.weightLb = set.weightLb;
        if (set.reps != null) copy.reps = set.reps;
        if (set.rpe != null) copy.rpe = set.rpe;
        if (set.durationSec != null) copy.durationSec = set.durationSec;
        if (set.distanceMeters != null) copy.distanceMeters = set.distanceMeters;
        // What the coach asked this set to be, so its row can say "drop". It
        // is what was asked, not a claim about what was done, and it never
        // reaches the coach: SHARE-FORMAT has no set type.
        const kind = LiftSetTypes.kindOf(set);
        if (kind) copy.kind = kind;
        return copy;
      }),
    })),
  };

  workouts.push(session);
  save(KEY.workouts, workouts);

  // Only a dated prescription gets marked as started. A template is reusable
  // by definition, so starting it must not consume it.
  if (training.some((t) => t.id === prescription.id)) {
    training = training.map((t) =>
      (t.id === prescription.id ? { ...t, startedSessionId: session.id } : t));
    save(KEY.training, training);
  }
  render();
}

async function checkForIncomingPlan() {
  if (!location.hash || location.hash.length < 4) return;

  let payload;
  try {
    payload = await decodeIncomingPlan(location.hash);
  } catch (e) {
    alert(e.message);
    history.replaceState(null, '', location.pathname);
    return;
  }
  if (!payload) return;

  // A plan is addressed, not broadcast. Refusing one meant for someone else
  // is the whole reason the id travels with it.
  const mine = coach && coach.id;
  if (payload.l && mine && payload.l !== mine) {
    alert(t('That plan was sent to a different person, so it has not been opened. '
        + 'Ask your coach to send one addressed to you.'));
    history.replaceState(null, '', location.pathname);
    return;
  }

  const from = payload.n ? t('from {coach}', { coach: payload.n }) : t('from your coach');
  const meals = (payload.m || []).length;
  const recipeCount = (payload.r || []).length;
  const sessionCount = (payload.k || []).length;

  // Naming both halves is what makes a client running an older build notice
  // that the training never arrived. See "Changing this" in PLAN-FORMAT.md.
  const workoutCount = (payload.w || []).length;
  const pickCount = (payload.rf || []).length;
  const holds = [];
  if (meals) {
    holds.push(t('{meals} and {recipes}', { meals: tn('{count} meal', '{count} meals', meals), recipes: tn('{count} recipe', '{count} recipes', recipeCount) }));
             
  } else if (recipeCount) {
    // A library send: recipes to keep, with nothing booked into a day.
    holds.push(tn('{count} recipe to keep', '{count} recipes to keep', recipeCount));
  }
  if (sessionCount) holds.push(tn('{count} session', '{count} sessions', sessionCount));
  else if (workoutCount) {
    holds.push(tn('{count} workout to keep', '{count} workouts to keep', workoutCount));
  }
  // Named like the other halves, so a plan that is only picks is not silent.
  if (pickCount) {
    holds.push(tn('{count} Road Food pick', '{count} Road Food picks', pickCount));
  }
  if (!holds.length) return;

  // Only a send that books days replaces anything. Saying otherwise about a
  // recipe handed over on its own is a warning about a thing that cannot happen.
  const schedules = meals || sessionCount;
  const ok = confirm(
    t('A plan {from}.', { from }) + `\n\n${holds.join('\n')}\n\n`
    + (schedules
      ? t('Take it in? Anything already planned for those days is replaced.')
      : t('Keep it?')));

  history.replaceState(null, '', location.pathname);
  if (!ok) return;

  const addedMeals = importPlan(payload);
  const addedSessions = importTraining(payload);
  const addedPicks = importRoadPicks(payload);
  // A new plan brings the week card back to the day on screen: it was very
  // likely parked on an older week, and the week that just arrived is the one
  // being asked about.
  resetPlanWeek();

  const took = [];
  if (addedMeals) took.push(tn('{count} meal', '{count} meals', addedMeals));
  else if (recipeCount) took.push(tn('{count} recipe', '{count} recipes', recipeCount));
  if (addedSessions) {
    took.push(sessionCount
      ? tn('{count} session', '{count} sessions', addedSessions)
      : tn('{count} workout', '{count} workouts', addedSessions));
  }
  if (addedPicks) took.push(tn('{count} Road Food pick', '{count} Road Food picks', addedPicks));
  alert(t('Added {what}.', { what: took.length > 2
    ? t('{list} and {last}', { list: took.slice(0, -1).join(', '), last: took[took.length - 1] })
    : took.join(t(' and ')) }));
  // Picks on their own belong on the screen that shows them.
  if (!addedMeals && !addedSessions && !recipeCount && !workoutCount && addedPicks) {
    openRoadFood();
    return;
  }
  showTab(addedMeals || (recipeCount && !workoutCount) ? 'cook' : 'train');
}

checkForIncomingPlan();

/* ---------------- ingredient lookup ----------------
 *
 * Same data layer as the Coach app (foods.js) and the same two sources, so a
 * recipe a coach costs and a recipe you write yourself carry comparable
 * numbers rather than two different people's guesses.
 */

let ingredientSource = 'library';
let ingredientTally = null;

const emptyTally = () => ({
  calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, lines: 0,
  // Fiber is summed over the lines that recorded it, and fills the field only
  // when at least one did: Open Food Facts often has none, and a product that
  // states no fiber is not 0 g of it (LiftCore's NutritionFacts sum, where
  // nil + nil stays nil).
  fiberLines: 0,
  // Saturated fat, sugar and sodium are summed over the lines that recorded
  // them, with a count, so the tally can tell a whole recipe from part of one.
  details: { saturatedFatG: 0, sugarG: 0, sodiumMg: 0 },
  detailLines: { saturatedFatG: 0, sugarG: 0, sodiumMg: 0 },
});

function renderIngredientSources() {
  chips($('#ing-source'),
    [{ label: t('Ingredients'), v: 'library' }, { label: t('Packaged & barcodes'), v: 'packaged' }],
    (i) => i.v === ingredientSource,
    (i) => {
      ingredientSource = i.v;
      renderIngredientSources();
      const query = $('#ing-query').value.trim();
      if (query) runIngredientSearch(query);
    });

  $('#ing-query').placeholder = ingredientSource === 'library'
    ? t('Chicken breast, oats, olive oil...')
    : t('Brand name, or a barcode');
}

/* A slow answer must not land on top of a newer ingredient search. */
let ingredientTurn = 0;

async function runIngredientSearch(query) {
  const turn = ++ingredientTurn;
  const box = $('#ing-results');
  box.innerHTML = '';
  box.appendChild(el('p', 'muted', t('Searching...')));

  if (ingredientSource === 'library') {
    await loadFoodLibrary();
    if (foodLibraryError) {
      box.innerHTML = '';
      box.appendChild(el('p', 'muted',
        t('Could not load the ingredient database ({error}).', { error: foodLibraryError })));
      return;
    }
    showIngredientHits(searchFoodLibrary(query));
    return;
  }

  const barcode = LiftBarcode.typed(query);
  if (barcode) {
    const say = (words) => { box.innerHTML = ''; box.appendChild(el('p', 'muted', words)); };
    const found = await lookUpBarcode(barcode, (manifest) => { if (turn === ingredientTurn) say(downloadingText(manifest)); });
    if (turn !== ingredientTurn) return;
    if (found.hit) showIngredientHits([ingredientHit(found.hit)]);
    else say(found.unavailable ? unavailableText() : t('No product found for that barcode.'));
    return;
  }

  try {
    const hits = await searchPackagedFoods(query);
    if (turn === ingredientTurn) showIngredientHits(hits);
  } catch (e) {
    if (turn !== ingredientTurn) return;
    box.innerHTML = '';
    box.appendChild(el('p', 'muted', t('Could not reach Open Food Facts ({error}).', { error: e.message })));
  }
}

/** A barcode's food as the ingredient picker reads a hit: per gram, or per
 *  milliliter for a drink. */
function ingredientHit(found) {
  const unit = {};
  Object.entries(found.per100).forEach(([k, v]) => { unit[k] = v == null ? null : v / 100; });
  ['fiberG', 'saturatedFatG', 'sugarG', 'sodiumMg'].forEach((k) => { if (unit[k] === undefined) unit[k] = null; });
  const per = found.per100;
  return {
    name: found.name, category: 'Packaged', per: found.perMilliliter ? 'ml' : 'g', unit,
    label: t('{kcal} kcal {basis} · P {p} C {c} F {f}', {
      kcal: Math.round(per.calories), basis: found.perMilliliter ? t('per 100 ml') : t('per 100 g'),
      p: Math.round(per.proteinG), c: Math.round(per.carbsG), f: Math.round(per.fatG),
    }) + ' · ' + found.source,
  };
}

function showIngredientHits(hits) {
  const box = $('#ing-results');
  box.innerHTML = '';
  if (!hits.length) {
    box.appendChild(el('p', 'muted', t('Nothing found for that.')));
    return;
  }

  hits.slice(0, 12).forEach((hit) => {
    const card = el('div', 'card');
    card.appendChild(el('div', null, hit.name));
    card.appendChild(el('p', 'muted', hit.label));

    const row = el('div', 'row');
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.inputMode = 'decimal';
    amount.min = '0';
    const words = { g: [t('Grams'), t('Add grams')], ml: [t('Milliliters'), t('Add ml')] }[hit.per]
      || [t('Servings'), t('Add servings')];
    amount.value = hit.per === 'serving' ? '1' : '100';
    amount.setAttribute('aria-label', words[0]);
    row.appendChild(amount);

    const add = el('button', null, words[1]);
    add.onclick = () => {
      const quantity = parseFloat(amount.value);
      if (!quantity || quantity <= 0) return;
      addIngredient(hit, quantity);
    };
    row.appendChild(add);
    card.appendChild(row);
    box.appendChild(card);
  });
}

function addIngredient(hit, quantity) {
  const field = $('#r-ingredients');
  const line = foodLine(hit, quantity);
  field.value = field.value.trim() ? `${field.value.replace(/\s+$/, '')}\n${line}` : line;

  if (!ingredientTally) ingredientTally = emptyTally();
  const contribution = foodContribution(hit, quantity);
  ['calories', 'proteinG', 'carbsG', 'fatG'].forEach((key) => {
    ingredientTally[key] += contribution[key];
  });
  if (contribution.fiberG != null) {
    ingredientTally.fiberG += contribution.fiberG;
    ingredientTally.fiberLines += 1;
  }
  LiftNutrients.FIELDS.forEach((field) => {
    if (contribution[field] == null) return;
    ingredientTally.details[field] += contribution[field];
    ingredientTally.detailLines[field] += 1;
  });
  ingredientTally.lines += 1;

  applyTally();
  $('#ing-results').innerHTML = '';
  $('#ing-query').value = '';
}

/* Only fields you have not typed into are filled in. A looked-up figure must
 * never quietly overwrite a number entered deliberately. */
function applyTally() {
  const note = $('#ing-tally');
  if (!ingredientTally || !ingredientTally.lines) {
    note.textContent = '';
    return;
  }

  const servings = parseFloat($('#r-servings').value) || 1;
  const perServing = {
    // Absent when no looked-up line recorded fiber: the field is left as it
    // is rather than given a 0 g nobody measured.
    ...(ingredientTally.fiberLines ? { '#r-fib': ingredientTally.fiberG / servings } : {}),
    '#r-cal': ingredientTally.calories / servings,
    '#r-p': ingredientTally.proteinG / servings,
    '#r-c': ingredientTally.carbsG / servings,
    '#r-f': ingredientTally.fatG / servings,
  };

  Object.entries(perServing).forEach(([selector, value]) => {
    const field = $(selector);
    if (field.dataset.typed === '1') return;
    field.value = Math.round(value);
  });

  // A detail is filled in only when every looked-up ingredient recorded it. A
  // sodium figure from two of five ingredients is a floor, and written into a
  // recipe's per-serving field it would read as the whole dish.
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([key, selector]) => {
    const field = $(selector);
    if (field.dataset.typed === '1') return;
    field.value = ingredientTally.detailLines[key] === ingredientTally.lines
      ? LiftNutrients.roundField(key, ingredientTally.details[key] / servings)
      : '';
  });
  renderRecipeMoreSummary();

  const round = (n) => Math.round(n).toLocaleString();
  note.textContent = tn('{count} looked-up ingredient - {total} kcal for the whole recipe, {each} a serving.', '{count} looked-up ingredients - {total} kcal for the whole recipe, {each} a serving.', ingredientTally.lines, { total: round(ingredientTally.calories), each: round(ingredientTally.calories / servings) });
    
    
    
}

$('#r-weight').addEventListener('input', renderRecipeWeightEach);
$('#r-servings').addEventListener('input', renderRecipeWeightEach);

['#r-cal', '#r-p', '#r-c', '#r-f', '#r-fib', '#r-sat', '#r-sugar', '#r-sodium'].forEach((selector) => {
  $(selector).addEventListener('input', (e) => { e.target.dataset.typed = '1'; });
});
['#r-sat', '#r-sugar', '#r-sodium'].forEach((selector) => {
  $(selector).addEventListener('input', renderRecipeMoreSummary);
});

$('#r-servings').addEventListener('input', applyTally);

$('#ing-go').onclick = () => {
  const query = $('#ing-query').value.trim();
  if (query) runIngredientSearch(query);
};

$('#ing-query').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#ing-go').click(); }
});

renderIngredientSources();

/* Published for watch-scan.js, which is a separate script rather than more
 * lines in this file. Top-level const/let never land on window by themselves.
 *
 * `food` and `foodDate` are NOT published by value: both are `let`s app.js
 * can rebind or reassign, and a snapshot published once at load time would
 * go stale forever the first time that happened, while watch-scan.js kept
 * reading or writing the abandoned copy. Instead this publishes functions
 * that close over the live bindings and do the whole read or write
 * themselves. */
Object.assign(window, {
  KEY,
  uid,
  dateKey,
  // Adds records to the live food array, persists, and re-renders -- the
  // only supported way for watch-scan.js to write an import.
  //
  // Skips any record whose id is already in the store. The watch only
  // clears its on-screen log on a manual tap, so the same codes are still
  // there to be rescanned by accident -- and watch-scan.js gives every
  // imported record a deterministic id (export timestamp + logged time +
  // position in the code) precisely so that a re-import of the same code
  // produces the same ids and can be told apart from new ones here, against
  // the live store, rather than by a random id that would just double the
  // day silently every time. Returns the records actually written, so the
  // caller can report what happened and, e.g., navigate to what landed.
  addFoodEntries: (records) => {
    const existingIds = new Set(food.map((f) => f.id));
    const fresh = records.filter((r) => !existingIds.has(r.id));
    fresh.forEach((r) => food.push(r));
    save(KEY.food, food);
    render();
    return { imported: fresh, skipped: records.length - fresh.length };
  },
  // Points the Food tab at a specific day and switches to it. `foodDate` is
  // also a `let` (see the comment above) -- published the same way as
  // addFoodEntries, as a setter closing over the live binding, rather than
  // by value. Used after a successful import so the user lands on what they
  // just imported instead of staying on "Today" wondering where it went;
  // Previous/Next is the only other navigation, one day per tap, and the
  // watch retains its most recent 200 entries with no age limit, so the
  // oldest imported day could be an unbounded number of taps away.
  goToFoodDate: (day) => { foodDate = day; showTab('food'); },
});
