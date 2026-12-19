/* LIFT Coach — collates the logs clients send from LIFT.
 *
 * There is no server and no account. A client's log arrives inside the
 * fragment of a link (the part after '#', which browsers never transmit),
 * gets decoded here, and lives in localStorage on this device only.
 *
 * The wire format is documented in SHARE-FORMAT.md and is shared with the
 * Android, iOS and web versions of LIFT. Anything changed here has to change
 * in all four places, which is why the decoder below is deliberately dull.
 */

/* ---------------- storage ---------------- */

const KEY = { clients: 'coach.clients', settings: 'coach.settings' };
// Declared here, beside KEY, rather than down in their own sections: the
// backup and the Connect tab's storage note both need every key, and both
// can run before those sections are evaluated.
const COOK_KEY = { recipes: 'coach.recipes', plans: 'coach.plans',
                   roadPicks: 'coach.roadPicks' };
const TRAIN_KEY = { workouts: 'coach.workouts', sessions: 'coach.sessions' };
// What was actually sent, per client, so a plan is still there after it has
// left. Beside the others for the same reason: the backup and the Connect
// tab's storage note both need every key. See plan-log.js.
const PLAN_KEY = { sentPlans: 'coach.sentPlans' };
// What the coach writes on a client's shopping list: items they added, notes,
// and ticks. Each carries its client, as a planned meal does. See shopping.js.
const SHOP_KEY = { items: 'coach.shoppingItems', notes: 'coach.shoppingNotes',
                   ticks: 'coach.shoppingTicks' };

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.warn('could not read', key, e);
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    alert(t('Could not save — this device is out of storage for the app. '
        + 'Removing a client you no longer coach will free some.'));
    return false;
  }
}

/* Every client the coach has ever received a link from, keyed by the client
 * id that travels in the payload. Days are stored expanded rather than in the
 * compact wire shape: the compact shape exists to survive an email, and past
 * that point it only makes every read harder. */
let clients = load(KEY.clients, []);
let settings = load(KEY.settings, { name: '', email: '', unit: null });
// "rpe" (the default) or "rir": how effort reads on every screen here. Only
// the screen changes; what is stored and sent stays RPE (effort.js).
CoachEffort.setScale(settings.effort);

/* One row per send: the plan payload as JSON exactly as encoded, with the
 * canonical hash of it. Coach built the link fresh on every render and handed
 * it straight to the clipboard, so editing "Lower A" after sending left the
 * store no longer saying what the client got -- and the client page could
 * never put what was booked beside what came back. See plan-log.js.
 *
 * Declared up here with the roster rather than down in COOK beside the plans
 * it records, because the client page reads it and render() can run at module
 * scope before the COOK section is evaluated. */
let sentPlans = load(PLAN_KEY.sentPlans, []);

/* The shopping list's own rows: items added by hand or from a recipe, notes
 * on derived lines, and ticks per client. Up here for the reason sentPlans
 * is: the client removal and the backup read them before COOK is evaluated. */
let shoppingItems = load(SHOP_KEY.items, []);
let shoppingNotes = load(SHOP_KEY.notes, []);
let shoppingTicks = load(SHOP_KEY.ticks, {});

function saveShopping() {
  save(SHOP_KEY.items, shoppingItems);
  save(SHOP_KEY.notes, shoppingNotes);
  save(SHOP_KEY.ticks, shoppingTicks);
}

const persist = () => save(KEY.clients, clients);

/* ---------------- link codec ---------------- */

const b64urlToBytes = (s) => {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(t('This browser is too old to open LIFT links. Safari 16.4, '
                  + 'Chrome 103 or anything newer will work.'));
  }
  const stream = new Blob([bytes]).stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/* Pulls the payload out of anything that might hold it — a bare fragment, a
 * whole URL the coach pasted, or a URL a mail client has helpfully wrapped in
 * angle brackets. */
function extractFragment(text) {
  const trimmed = String(text || '').trim().replace(/^<|>$/g, '');
  const hash = trimmed.indexOf('#');
  const frag = hash >= 0 ? trimmed.slice(hash + 1) : trimmed;
  const match = frag.match(/^(\d+)([zu])([A-Za-z0-9_-]+)/);
  if (!match) return null;
  return { version: Number(match[1]), codec: match[2], data: match[3] };
}

async function decodeLink(text) {
  const parsed = extractFragment(text);
  if (!parsed) throw new Error(t("That doesn't look like a LIFT link."));
  if (parsed.version !== 1) {
    throw new Error(t('This link was made by a newer version of LIFT (format {version}). '
                  + 'Reload this page to update.', { version: parsed.version }));
  }
  const bytes = b64urlToBytes(parsed.data);
  const json = parsed.codec === 'z'
    ? await inflate(bytes)
    : new TextDecoder().decode(bytes);
  const payload = JSON.parse(json);
  if (!payload || !payload.c || !payload.c.i) {
    throw new Error(t('That link is missing the part that says who it is from.'));
  }
  return payload;
}

/* ---------------- dates ---------------- */

const pad2 = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayKey = () => dateKey(new Date());
const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

function shiftKey(key, days) {
  const dt = parseKey(key);
  dt.setDate(dt.getDate() + days);
  return dateKey(dt);
}

const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);

const shortDate = (key) => parseKey(key)
  .toLocaleDateString(CoachI18n.dateLocale(), { month: 'short', day: 'numeric' });

function agoLabel(key) {
  const n = daysBetween(key, todayKey());
  if (n <= 0) return t('today');
  if (n === 1) return t('yesterday');
  if (n < 14) return t('{n} days ago', { n });
  if (n < 60) return t('{n} weeks ago', { n: Math.round(n / 7) });
  return shortDate(key);
}

const lastNDays = (n, endKey = todayKey()) =>
  Array.from({ length: n }, (_, i) => shiftKey(endKey, -(n - 1 - i)));

/* ---------------- units and formatting ---------------- */

const LB_PER_KG = 2.2046226218;
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

/* Payloads are always pounds on the wire. The client's own preference rides
 * along so a kg lifter's coach sees the numbers that lifter would recognise,
 * but the coach can pin one unit for the whole roster. */
const unitFor = (client) => settings.unit || client.unit || 'lb';
const fromLb = (lb, unit) => (unit === 'kg' ? lb / LB_PER_KG : lb);

const num = (n) => Math.round(n).toLocaleString();
const weightText = (lb, unit) => `${num(fromLb(lb, unit))} ${unit}`;
const oneDp = (n) => (Math.round(n * 10) / 10).toFixed(1);

function deltaText(value, unit, invertColour = false) {
  if (value === null || value === undefined) return null;
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(rounded) < 0.05) return { text: t('level'), cls: '' };
  const up = rounded > 0;
  return {
    text: `${up ? '+' : '−'}${oneDp(Math.abs(rounded))} ${unit}`,
    cls: (up !== invertColour) ? 'up' : 'down',
  };
}

/* parser.js's `servingsLabel` and `dayLabel`, said in the chosen language.
 * parser.js is one of the four ingredient parsers that must read a line alike
 * (README "Contributing"), so it is left exactly as it is and its two display
 * helpers are said here instead: the same English, from the same numbers. */
const servingsText = (v) => tn(v, '{n} serving', '{n} servings', { n: trimNum(v) });
/** A meal slot's word ("DINNER" is "Dinner"), in the chosen language. */
const mealWord = (meal) => t(meal.charAt(0) + meal.slice(1).toLowerCase());
function dayWords(key) {
  if (key === todayKey()) return t('Today');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (key === dateKey(tomorrow)) return t('Tomorrow');
  return parseKey(key).toLocaleDateString(CoachI18n.dateLocale(), { weekday: 'long' });
}

/* ---------------- payload → client record ---------------- */

// expandSet and expandDay live in share-import.js, so node tests them.
const expandDay = (raw, dictExercises, dictFoods) =>
  CoachShareImport.expandDay(raw, dictExercises, dictFoods, MEALS);

function expand(payload) {
  const c = payload.c;
  const dictExercises = payload.x || [];
  const dictFoods = payload.fd || [];
  const days = {};
  (payload.d || []).forEach((raw) => {
    days[shiftKey(payload.r, raw.k || 0)] = expandDay(raw, dictExercises, dictFoods);
  });

  return {
    id: c.i,
    name: c.n || 'Unnamed client',
    sex: c.s || null,
    age: c.a ?? null,
    heightIn: c.h ?? null,
    unit: c.u === 'kg' ? 'kg' : 'lb',
    platform: c.p || null,
    goal: payload.g ? {
      calories: payload.g.c, proteinG: payload.g.p, fatG: payload.g.f,
      carbsG: payload.g.cb, fiberG: payload.g.fb,
    } : null,
    exportedAt: (payload.z || 0) * 1000,
    coverage: [payload.r, payload.t || payload.r],
    days,
    // All-time bests and the newest route, per SHARE-FORMAT.md "Outdoor". The
    // route is present only when the client chose to send it.
    outdoorBests: CoachRoute.readBests(payload.ob),
    lastRoute: CoachRoute.readLastRoute(payload.lr),
  };
}

/* Folds a freshly decoded payload into the roster.
 *
 * Whole days are replaced, never merged entry by entry: the window the client
 * sent is the truth for the days inside it, so something they deleted at home
 * disappears here too. Days before the window are kept, which is how a coach
 * accumulates a year of history from a rolling 8-week send. */
function absorb(incoming) {
  const existing = clients.find((x) => x.id === incoming.id);
  if (!existing) {
    clients.push({ ...incoming, receivedAt: Date.now() });
    persist();
    return { added: true, daysChanged: Object.keys(incoming.days).length };
  }

  let daysChanged = 0;
  Object.entries(incoming.days).forEach(([key, day]) => {
    if (JSON.stringify(existing.days[key]) !== JSON.stringify(day)) daysChanged++;
    existing.days[key] = day;
  });

  // Profile and goal come from whichever send is newer — a client who changed
  // their goal last week shouldn't have an old link undo it.
  if (!existing.exportedAt || incoming.exportedAt >= existing.exportedAt) {
    Object.assign(existing, {
      name: incoming.name, sex: incoming.sex, age: incoming.age,
      heightIn: incoming.heightIn, unit: incoming.unit, platform: incoming.platform,
      goal: incoming.goal, exportedAt: incoming.exportedAt,
      // Absent clears: a client who stops sending their route expects it gone.
      outdoorBests: incoming.outdoorBests, lastRoute: incoming.lastRoute,
    });
  }
  existing.receivedAt = Date.now();
  existing.coverage = [
    [existing.coverage?.[0], incoming.coverage[0]].filter(Boolean).sort()[0],
    [existing.coverage?.[1], incoming.coverage[1]].filter(Boolean).sort().pop(),
  ];
  persist();
  return { added: false, daysChanged };
}

/* ---------------- derived numbers ---------------- */

const dayKeys = (client) => Object.keys(client.days).sort();

const hasTraining = (day) => !!(day && day.exercises && day.exercises.length);
const hasFood = (day) => !!(day && day.foodTotals && day.foodTotals.calories > 0);

const setVolume = (s) =>
  (s.warmup || !s.weightLb || !s.reps) ? 0 : s.weightLb * s.reps;

const dayVolume = (day) => (day.exercises || [])
  .reduce((t, ex) => t + ex.sets.reduce((u, s) => u + setVolume(s), 0), 0);

const daySets = (day) => (day.exercises || [])
  .reduce((t, ex) => t + ex.sets.filter((s) => !s.warmup).length, 0);

/** Epley. Only means anything in the low rep ranges, so cap it. */
function estimatedOneRepMax(set) {
  if (set.warmup || !set.weightLb || !set.reps || set.reps > 12) return null;
  return set.weightLb * (1 + set.reps / 30);
}

function lastLogged(client) {
  const keys = dayKeys(client).filter((k) => {
    const day = client.days[k];
    return hasTraining(day) || hasFood(day);
  });
  return keys.length ? keys[keys.length - 1] : null;
}

/** Everything the roster and the client header need, over a span of days. */
function windowStats(client, span, endKey = todayKey()) {
  const keys = lastNDays(span, endKey);
  const goal = client.goal;
  let sessions = 0, sets = 0, volume = 0;
  let kcal = 0, protein = 0, foodDays = 0, proteinHits = 0, steps = 0, stepDays = 0;

  keys.forEach((key) => {
    const day = client.days[key];
    if (!day) return;
    if (hasTraining(day)) { sessions++; sets += daySets(day); volume += dayVolume(day); }
    if (hasFood(day)) {
      foodDays++;
      kcal += day.foodTotals.calories;
      protein += day.foodTotals.proteinG;
      // "Hit" is 95% of target, not 100% — nobody lands exactly on it, and a
      // threshold that nobody can meet stops being informative.
      if (goal && goal.proteinG && day.foodTotals.proteinG >= goal.proteinG * 0.95) proteinHits++;
    }
    if (day.steps != null) { steps += day.steps; stepDays++; }
  });

  return {
    span, sessions, sets, volume, foodDays,
    kcalAvg: foodDays ? Math.round(kcal / foodDays) : null,
    proteinAvg: foodDays ? Math.round(protein / foodDays) : null,
    proteinHitRate: foodDays ? proteinHits / foodDays : null,
    stepsAvg: stepDays ? Math.round(steps / stepDays) : null,
  };
}

/** Weekly buckets, newest last, aligned to the end date rather than to Monday
 *  so "this week" always means the last seven days the coach is looking at. */
function weeklyBuckets(client, weeks, endKey = todayKey()) {
  return Array.from({ length: weeks }, (_, i) => {
    const end = shiftKey(endKey, -7 * (weeks - 1 - i));
    const stats = windowStats(client, 7, end);
    return { end, start: shiftKey(end, -6), ...stats };
  });
}

function bodyweightSeries(client) {
  return dayKeys(client)
    .filter((k) => client.days[k].bodyweightLb != null)
    .map((k) => ({ key: k, lb: client.days[k].bodyweightLb }));
}

/** Every distinct lift the client has trained, most-recently-trained first. */
function exerciseIndex(client) {
  const map = new Map();
  dayKeys(client).forEach((key) => {
    (client.days[key].exercises || []).forEach((ex) => {
      // Name and equipment, not side: a lift's two limbs share one chip so
      // that they share one card, which is what makes an imbalance figure
      // possible at all. Side joins the key one level down, on the series
      // inside that card (CoachSides.splitSessions).
      const id = `${ex.name}|${ex.equipment}`.toLowerCase();
      if (!map.has(id)) {
        map.set(id, {
          id,
          name: ex.name,
          equipment: ex.equipment,
          label: ex.equipment ? `${ex.name} (${ex.equipment})` : ex.name,
          days: [],
        });
      }
      map.get(id).days.push({ key, ex });
    });
  });
  return [...map.values()].sort((a, b) =>
    b.days[b.days.length - 1].key.localeCompare(a.days[a.days.length - 1].key));
}

/* ---------------- tiny DOM helpers ---------------- */

const $ = (sel) => document.querySelector(sel);

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

function statline(parent, label, value) {
  const row = el('div', 'statline');
  row.appendChild(el('span', null, label));
  row.appendChild(el('span', null, value));
  parent.appendChild(row);
}

function table(parent, headers, rows) {
  const grid = el('table', 'grid');
  const head = el('tr');
  headers.forEach((h) => head.appendChild(el('th', null, h)));
  grid.appendChild(head);
  rows.forEach((cells) => {
    const tr = el('tr');
    cells.forEach((cell) => {
      const value = (cell && typeof cell === 'object') ? cell.text : cell;
      const td = el('td', (cell && cell.cls) || null, value === null || value === undefined ? '—' : String(value));
      tr.appendChild(td);
    });
    grid.appendChild(tr);
  });
  parent.appendChild(grid);
  return grid;
}

/* ---------------- charts ---------------- */

const CHART = {
  calories: 'var(--accent)', protein: 'var(--accent-2)', goal: 'var(--muted)',
  volume: 'var(--accent)', sets: 'var(--chart-3)', weight: 'var(--accent)', e1rm: 'var(--chart-3)',
};

function drawChart(canvas, series, labels) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  // Scaling for the display below overwrites the height attribute, so the
  // height the markup asked for is remembered the first time through. Reading
  // the attribute every time would multiply it by the pixel ratio on every
  // redraw, and the chart would march off the bottom of its own canvas.
  if (!canvas.dataset.h) canvas.dataset.h = canvas.getAttribute('height') || '150';
  // The dates get a band of their own under the plot, so the plot keeps the
  // height the markup gave it.
  const axisH = 18;
  const h = parseInt(canvas.dataset.h, 10) + axisH;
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

  // Weight charts spend their whole life in a narrow band near the top, so
  // they get a floor that isn't zero. Volume and calories start at zero
  // because "half as much" has to look like half as much.
  const floor = series.some((s) => s.zoom) ? Math.min(...all) * 0.97 : 0;
  const range = Math.max(max - floor, 1e-6);

  const pad = 16;
  const plotH = h - axisH - pad;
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
    ctx.lineWidth = s.dashed ? 1.5 : 2.5;
    ctx.setLineDash(s.dashed ? [4, 4] : []);
    ctx.lineCap = 'round';
    let prev = null;
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { prev = null; return; }  // gap, not zero
      const x = stepX * i;
      const y = plotH - ((v - floor) / range) * plotH + pad / 2;
      if (prev) {
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      if (!s.dashed) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      prev = [x, y];
    });
  });
  ctx.setLineDash([]);

  ctx.fillStyle = LiftAppearance.cssColor('var(--muted)');
  ctx.font = '12px -apple-system, sans-serif';
  ctx.fillText(num(max), 0, 11);

  // A few dates under the plot, each under its own point, in the reader's
  // locale (chart-dates.js chooses them and makes sure none collide).
  ctx.font = '11px -apple-system, sans-serif';
  ctx.textBaseline = 'bottom';
  CoachChartDates.ticks(labels, w, {
    measure: (text) => ctx.measureText(text).width, locale: CoachI18n.dateLocale(),
  })
    .forEach((tick) => {
      ctx.textAlign = tick.align;
      ctx.fillText(tick.text, tick.x, h - 2);
    });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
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

let currentTab = 'roster';
let openClientId = null;

/* From 1024px up, Roster and Client are one list/detail view: the roster in a
 * left column, the open client beside it. style.css does the layout off the
 * same width; this only decides what to render. It is a width, never a device
 * check -- an iPad in split view and a narrow desktop window are both phones
 * here, and a folding phone opened flat is not. */
const splitView = window.matchMedia('(min-width: 1024px)');

function showTab(name) {
  currentTab = name;
  // style.css reads this to show the roster beside a client, and the client
  // pane beside the roster, when the split view is on.
  document.body.dataset.tab = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  $('#' + name).classList.add('active');
  // The underline is colour; aria-current is the same fact for a screen reader.
  document.querySelectorAll('#tabs button').forEach((b) => {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  render();
}

function openClient(id) {
  openClientId = id;
  $('#tab-client').disabled = false;
  showTab('client');
}

/* ---------------- roster ---------------- */

const STALE_DAYS = 7;

function renderRoster() {
  const empty = $('#roster-empty');
  const list = $('#roster-list');
  const alerts = $('#roster-alerts');
  list.innerHTML = '';
  alerts.innerHTML = '';

  empty.classList.toggle('hidden', clients.length > 0);
  $('#roster-tools').classList.toggle('hidden', clients.length === 0);
  if (!clients.length) return;

  const rows = clients.map((client) => {
    const last = lastLogged(client);
    const week = windowStats(client, 7);
    const prior = windowStats(client, 7, shiftKey(todayKey(), -7));
    const silentFor = last ? daysBetween(last, todayKey()) : 999;
    return { client, last, week, prior, silentFor };
  });

  // Anyone who has gone quiet floats to the top — that is the whole reason a
  // coach opens this on a Monday morning.
  rows.sort((a, b) => b.silentFor - a.silentFor || a.client.name.localeCompare(b.client.name));

  const quiet = rows.filter((r) => r.silentFor >= STALE_DAYS);
  if (quiet.length) {
    const names = quiet.map((r) => r.client.name.split(' ')[0]).join(', ');
    alerts.appendChild(el('div', 'alert', tn(quiet.length,
      'One client has logged nothing in a week: {names}.',
      '{n} clients have logged nothing in a week: {names}.', { names })));
  }

  rows.forEach(({ client, last, week, prior, silentFor }) => {
    const unit = unitFor(client);
    const row = el('button', 'client-row' + (silentFor >= STALE_DAYS ? ' stale' : ''));
    row.appendChild(el('span', 'name', client.name));
    row.appendChild(el('span', 'when', last ? t('logged {ago}', { ago: agoLabel(last) }) : t('nothing logged')));

    const metrics = el('div', 'metrics');
    const metric = (label, value, extraClass) => {
      const span = el('span');
      span.appendChild(el('b', extraClass, value));
      span.appendChild(document.createTextNode(' ' + label));
      metrics.appendChild(span);
    };

    metric(t('sessions'), String(week.sessions));
    metric(t('sets'), String(week.sets));

    // The week-on-week change only appears when there is a previous week to
    // compare against. "−100%" against a rest week is noise dressed as a signal.
    if (week.volume) {
      const change = prior.volume ? ((week.volume - prior.volume) / prior.volume) * 100 : null;
      const arrow = change === null ? ''
        : ` (${change >= 0 ? '+' : '−'}${Math.abs(Math.round(change))}%)`;
      metric(t('volume') + arrow, weightText(week.volume, unit));
    }

    if (week.kcalAvg != null) {
      const goal = client.goal ? client.goal.calories : null;
      const off = goal ? Math.round(((week.kcalAvg - goal) / goal) * 100) : null;
      metric(t('kcal/day') + (off === null ? '' : ` (${off >= 0 ? '+' : '−'}${Math.abs(off)}%)`),
        num(week.kcalAvg));
    }

    if (week.proteinHitRate != null) {
      metric(t('protein days on target'),
        `${Math.round(week.proteinHitRate * 100)}%`,
        week.proteinHitRate < 0.6 ? 'under' : null);
    }

    row.appendChild(metrics);
    if (client.id === openClientId) row.classList.add('selected');
    row.onclick = () => openClient(client.id);
    list.appendChild(row);
  });
}

/* ---------------- one client ---------------- */

let openLiftId = null;

function currentClient() {
  return clients.find((c) => c.id === openClientId) || null;
}

function renderClient() {
  const client = currentClient();
  if (!client) {
    // Beside the roster there is nowhere to go back to: say so in place.
    if (splitView.matches) {
      $('#client-empty').classList.remove('hidden');
      $('#client-body').classList.add('hidden');
      return;
    }
    showTab('roster');
    return;
  }
  $('#client-empty').classList.add('hidden');
  $('#client-body').classList.remove('hidden');
  const unit = unitFor(client);

  renderClientHead(client, unit);
  renderWeeks(client, unit);
  renderVolumeChart(client, unit);
  renderFuel(client);
  renderBodyweight(client, unit);
  renderTape(client, unit);
  renderLifts(client, unit);
  renderOutdoor(client, unit);
  renderBooked(client, unit);
  renderSessions(client, unit);
}

/* ---------------- outdoor ----------------
 *
 * What the client ran, walked and hiked, from SHARE-FORMAT.md "Outdoor". The
 * reading and formatting rules are route.js. The map is the client's newest
 * route with its first and last 200 m already cut off by their app. It is
 * drawn on a canvas, and over streets once the coach has downloaded the area
 * (map/map.js, the kit's module). Viewing a map asks for nothing but this
 * app's own files; the only request to a map server is a download the coach
 * starts. That download tells the map server the tile coordinates of the area
 * around the client's route (so, roughly where the client runs) and the
 * coach's IP address; nothing goes to the developer, and nothing is asked for
 * while anyone looks at a map. */

const hasOutdoor = (day) => !!(day && day.outdoor && day.outdoor.length);

function drawRoute(canvas, points, aspect) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth;
  const h = Math.round(w / aspect);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const pts = CoachRoute.project(points, w, h);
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

/* ---------------- street maps ----------------
 *
 * map/map.js is dugcanlift-kit's module, copied byte for byte and pinned by
 * map.test.mjs. This is only the wiring: where the route is drawn, the
 * download offer under it, and the Maps list in Connect. MapLibre itself
 * (1 MB) is not a script tag: it is loaded the first time a downloaded area
 * could be shown, and the service worker keeps it, so a coach who never
 * downloads a map never pays for it. */

const hasStreetMaps = typeof LiftMap !== 'undefined';
if (hasStreetMaps) {
  LiftMap.configure({
    cachePrefix: 'coach-map-',
    storageKey: 'coach.mapAreas',
    base: '/coach/map/',
  });
}

let mapEnginePromise = null;
/** Resolves true once window.maplibregl exists, false if it cannot be loaded (offline before first use). */
function loadMapEngine() {
  if (window.maplibregl) return Promise.resolve(true);
  if (!mapEnginePromise) {
    mapEnginePromise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'map/maplibre-gl.js';
      script.onload = () => resolve(true);
      script.onerror = () => { script.remove(); mapEnginePromise = null; resolve(false); };
      document.head.appendChild(script);
    });
  }
  return mapEnginePromise;
}

/** The route currently on screen, so the next render lets go of its map. */
let routeView = null;

function clearRouteView() {
  if (routeView) routeView.stop();
  routeView = null;
}

/** The plain line, which is what every route is until its streets are downloaded. */
function lineInto(container, points) {
  container.innerHTML = '';
  const canvas = el('canvas', 'route');
  container.appendChild(canvas);
  drawRoute(canvas, points, 2);
}

function mountRouteMap(holder, points) {
  if (!hasStreetMaps) { lineInto(holder, points); return; }
  const dark = () => LiftAppearance.resolved() === 'dark';
  const handle = LiftMap.mount(holder, points, {
    aspect: 2,
    dark: dark(),
    fallback: (container) => lineInto(container, points),
  });
  const view = { handle, stop: null };
  const wake = () => loadMapEngine().then((ready) => {
    if (ready && routeView === view) handle.update(points, { dark: dark() });
  });
  // A download finishing (here or in another tab) is when a map becomes possible.
  window.addEventListener('liftmap:changed', wake);
  view.stop = () => { window.removeEventListener('liftmap:changed', wake); handle.destroy(); };
  routeView = view;
  if (LiftMap.areas().length) wake();
}

/** Downloads on screen or running, by route key: a re-render finds its sheet here instead of wiping it. */
const streetRuns = new Map();

/**
 * The download sheet, in place of the button it was opened from. `opts`:
 * plan, name, note (an extra line), areaId (to pick up an unfinished area),
 * key (the route, so a re-render can find the sheet again), onDone(area) (a
 * promise: Update deletes the old area here) and onClose(box). The words are
 * the kit's (LiftMap.copy). The run outlives its box: when the page is drawn
 * again, `resumeStreetsSheet` puts the same sheet, with its progress, in the
 * new one.
 */
function openStreetsSheet(box, opts) {
  const words = LiftMap.copy;
  const run = {
    box, areaId: opts.areaId || null, controller: null, state: 'idle',
    bar: null, done: 0, total: opts.plan.tiles.length,
  };
  if (opts.key) streetRuns.set(opts.key, run);
  box.dataset.sheet = '1';

  const close = () => {
    if (opts.key && streetRuns.get(opts.key) === run) streetRuns.delete(opts.key);
    const where = run.box;
    delete where.dataset.sheet;
    where.innerHTML = '';
    opts.onClose(where);
  };

  const frame = () => {
    run.box.innerHTML = '';
    run.bar = null;
    const card = el('div', 'card streets-sheet');
    card.appendChild(el('strong', 'cardtitle', t(words.title)));
    card.appendChild(el('p', null, opts.name));
    run.box.appendChild(card);
    return card;
  };
  const buttons = (card, ...pairs) => {
    const row = el('div', 'row');
    pairs.forEach(([label, cls, fn]) => {
      const b = el('button', cls, label);
      b.onclick = fn;
      row.appendChild(b);
    });
    card.appendChild(row);
  };

  run.paint = () => {
    const card = frame();
    if (run.state === 'busy') {
      card.appendChild(el('p', null, t(words.downloading)));
      run.bar = el('progress');
      run.bar.max = run.total || 1;
      run.bar.value = run.done;
      card.appendChild(run.bar);
      buttons(card, [t(words.cancel), 'ghost', () => run.controller.abort()]);
    } else if (run.state === 'failed') {
      card.appendChild(el('p', null, t(words.failure)));
      buttons(card, [t(words.tryAgain), null, start], [t(words.cancel), 'ghost', close]);
    } else {
      card.appendChild(el('p', null, mapSizeText(opts.plan.estimatedBytes)));
      card.appendChild(el('p', 'muted small', t(words.source)));
      card.appendChild(el('p', 'muted small', t(words.serverLearns)));
      if (opts.note) card.appendChild(el('p', 'muted small', opts.note));
      buttons(card, [t(words.download), null, start], [t(words.cancel), 'ghost', close]);
    }
  };

  function start() {
    run.controller = new AbortController();
    run.state = 'busy';
    run.done = 0;
    run.total = opts.plan.tiles.length;
    run.paint();
    const progress = (done, total) => {
      run.done = done;
      run.total = total || 1;
      if (run.bar) { run.bar.max = run.total; run.bar.value = done; }
    };
    const signal = run.controller.signal;
    const job = run.areaId
      ? LiftMap.resume(run.areaId, opts.plan, progress, { signal })
      : LiftMap.download(opts.plan, opts.name, progress, { signal });
    job
      .then((area) => (opts.onDone ? opts.onDone(area) : null))
      .then(close, (e) => {
        if (e && e.code === 'cancelled') { close(); return; }
        if (e && e.areaId) run.areaId = e.areaId;
        run.state = 'failed';
        run.paint();
      });
  }

  run.paint();
}

/** The kit's "About 24.8 MB" (map/map.js, pinned, so its words are English):
 *  the size kept as the kit wrote it, the words around it translated. */
function mapSizeText(bytes) {
  const text = LiftMap.sizeText(bytes);
  return text.startsWith('About ') ? t('About {size}', { size: text.slice('About '.length) }) : text;
}

/** Puts a running or failed sheet back after the page was drawn again; false when there is none. */
function resumeStreetsSheet(key, box) {
  const run = streetRuns.get(key);
  if (!run) return false;
  run.box = box;
  box.dataset.sheet = '1';
  run.paint();
  return true;
}

/** Under the route: the offer to download its streets, until they are downloaded. */
function renderStreetsOffer(box, client, points) {
  box.innerHTML = '';
  if (!hasStreetMaps) return;
  const bounds = points.length >= 2 ? LiftMap.around(points) : null;
  const key = bounds
    ? `${client.id}|${[bounds.south, bounds.west, bounds.north, bounds.east].map((n) => n.toFixed(5)).join(',')}`
    : null;
  const choice = CoachStreetOffer.decide({
    pointCount: bounds ? points.length : 0,
    covered: !!bounds && LiftMap.covers(bounds),
    running: !!key && !!streetRuns.get(key),
  });
  if (choice === 'sheet') { resumeStreetsSheet(key, box); return; }
  if (choice !== 'button') return;
  const button = el('button', 'ghost wide', t(LiftMap.copy.forThisRoute));
  button.onclick = () => openStreetsSheet(box, {
    plan: LiftMap.planForRoute(bounds),
    name: t("{name}'s route", { name: client.name }),
    note: t("This asks for the area around your client's route."),
    key,
    onClose: (where) => renderStreetsOffer(where, client, points),
  });
  box.appendChild(button);
}

/** Connect → Maps: what is downloaded, Update, Delete, and an unfinished one's Try again. */
function renderMaps() {
  const panel = $('#maps-panel');
  if (!hasStreetMaps) { panel.classList.add('hidden'); return; }
  const list = $('#maps-list');
  if (list.querySelector('[data-sheet]')) return; // a download is on screen; it redraws when it ends
  const words = LiftMap.copy;
  list.innerHTML = '';
  $('#maps-footer').textContent = t(words.mapsFooter);

  const row = (area, detail, actions) => {
    const box = el('div', 'maps-row');
    box.appendChild(el('strong', null, area.name));
    box.appendChild(el('div', 'muted small', detail));
    const bar = el('div', 'row');
    actions(bar, box);
    box.appendChild(bar);
    list.appendChild(box);
  };
  const act = (bar, label, cls, fn) => {
    const b = el('button', cls, label);
    b.onclick = fn;
    bar.appendChild(b);
  };
  const remove = (area) => {
    if (!confirm(`${t('Delete {name}?', { name: area.name })}\n\n${t(words.deleteMessage)}`)) return;
    LiftMap.deleteArea(area.id).then(renderMaps, renderMaps);
  };
  // A sheet takes the row's place; the sheet's own close redraws the list.
  const sheet = (area, extra) => {
    list.innerHTML = '';
    const box = el('div');
    list.appendChild(box);
    openStreetsSheet(box, Object.assign({
      plan: LiftMap.replan(area), name: area.name, onClose: renderMaps,
    }, extra));
  };

  const finished = LiftMap.areas();
  finished.forEach((area) => row(area, LiftMap.detailLine(area), (bar) => {
    act(bar, t(words.update), 'ghost', () => sheet(area, { onDone: () => LiftMap.deleteArea(area.id) }));
    act(bar, t(words.delete), 'ghost', () => remove(area));
  }));
  LiftMap.unfinishedAreas().forEach((area) => row(area, t(words.notFinished), (bar) => {
    act(bar, t(words.tryAgain), 'ghost', () => sheet(area, { areaId: area.id }));
    act(bar, t(words.delete), 'ghost', () => remove(area));
  }));
  if (!finished.length && !LiftMap.unfinishedAreas().length) {
    list.appendChild(el('p', 'muted', t(words.noStreets)));
  }
}
if (hasStreetMaps) window.addEventListener('liftmap:changed', renderMaps);

function outdoorStats(parent, stats) {
  const grid = el('div', 'stats');
  stats.forEach(([label, value]) => {
    const cell = el('div');
    cell.appendChild(el('div', 'muted small', label));
    cell.appendChild(el('div', 'stat', value));
    grid.appendChild(cell);
  });
  parent.appendChild(grid);
}

function renderOutdoor(client, unit) {
  const node = $('#client-outdoor');
  clearRouteView();
  node.innerHTML = '';
  const du = CoachRoute.distanceUnit(unit);
  const recent = dayKeys(client).filter((k) => hasOutdoor(client.days[k])).reverse();
  const route = client.lastRoute;
  const bests = client.outdoorBests;
  const heading = $('#client-outdoor-heading');
  let drawRouteAfter = null;

  if (!route && !bests && !recent.length) {
    heading.classList.add('hidden');
    return;
  }
  heading.classList.remove('hidden');

  if (route) {
    const card = el('div', 'card');
    card.appendChild(el('strong', 'cardtitle', t('Last route')));
    const holder = el('div', 'routemap');
    card.appendChild(holder);
    const line = el('div', 'routeline');
    line.appendChild(el('span', null, t(CoachRoute.typeLabel(route.type))));
    line.appendChild(el('span', 'muted', new Date(route.startedAt).toLocaleDateString(CoachI18n.dateLocale(),
      { weekday: 'short', month: 'short', day: 'numeric' })));
    card.appendChild(line);
    outdoorStats(card, [
      [t('Distance'), CoachRoute.distanceText(route.distanceM, du)],
      [t('Time'), route.durationSec != null ? CoachRoute.durationText(route.durationSec) : '—'],
      [t('Pace'), CoachRoute.activityPace(route.distanceM, route.durationSec, du) || '—'],
    ]);
    card.appendChild(el('p', 'muted small', t('The first and last 200 m are left off by the client\'s app.')));
    const offer = el('div', 'streets-offer');
    card.appendChild(offer);
    renderStreetsOffer(offer, client, route.points);
    node.appendChild(card);
    // Drawn once every outdoor card is in: on a wide screen the cards share a
    // grid, and the route card is only full width until its neighbours arrive.
    // Measured any earlier, the map is drawn for a card twice its final width.
    drawRouteAfter = () => mountRouteMap(holder, route.points);
  }

  if (bests) {
    const card = el('div', 'card');
    card.appendChild(el('strong', 'cardtitle', t('Personal bests')));
    bests.forEach((b) => {
      card.appendChild(el('div', 'besthead',
        `${t(CoachRoute.typeLabel(b.type))} · ${tn(b.count, '{n} activity', '{n} activities')}`));
      outdoorStats(card, [
        [t('Farthest'), b.farthestM != null ? CoachRoute.distanceText(b.farthestM, du) : '—'],
        [t('Longest'), b.longestSec != null ? CoachRoute.durationText(b.longestSec) : '—'],
        [t('Fastest pace'), b.fastestSecPerKm != null ? CoachRoute.paceText(b.fastestSecPerKm, du) : '—'],
      ]);
    });
    node.appendChild(card);
  }

  if (recent.length) {
    const card = el('div', 'card');
    card.appendChild(el('strong', 'cardtitle', t('Recent')));
    recent.slice(0, 10).forEach((key) => {
      client.days[key].outdoor.forEach((a) => {
        const row = el('div', 'statline');
        row.appendChild(el('span', null, `${shortDate(key)} · ${t(CoachRoute.typeLabel(a.type))}`));
        row.appendChild(el('span', 'muted',
          `${CoachRoute.distanceText(a.distanceM, du)} · ${a.durationSec != null ? CoachRoute.durationText(a.durationSec) : '—'}`));
        card.appendChild(row);
      });
    });
    node.appendChild(card);
  }

  if (drawRouteAfter) drawRouteAfter();
}

function renderClientHead(client, unit) {
  const head = $('#client-head');
  head.innerHTML = '';

  const card = el('div', 'card');
  card.appendChild(el('p', 'big', client.name));

  const bits = [];
  if (client.age != null) bits.push(`${client.age}`);
  if (client.sex) bits.push(client.sex);
  if (client.heightIn) bits.push(`${Math.floor(client.heightIn / 12)}′${client.heightIn % 12}″`);
  const latest = bodyweightSeries(client).pop();
  if (latest) bits.push(weightText(latest.lb, unit));
  if (bits.length) card.appendChild(el('p', 'muted', bits.join(' · ')));

  const last = lastLogged(client);
  card.appendChild(el('p', 'muted',
    (last ? t('Last logged {ago}.', { ago: agoLabel(last) }) + ' ' : t('Nothing logged yet.') + ' ')
    + t('History {from} – {to}.', { from: shortDate(client.coverage[0]), to: shortDate(client.coverage[1]) })));

  const week = windowStats(client, 7);
  const month = windowStats(client, 28);
  const summary = el('div');
  statline(summary, t('Sessions'), t('{week} this week · {month} in 4 weeks', { week: week.sessions, month: month.sessions }));
  statline(summary, t('Working sets'), t('{week} this week · {month} in 4 weeks', { week: week.sets, month: month.sets }));
  statline(summary, t('Volume'), t('{amount} this week', { amount: weightText(week.volume, unit) }));
  if (month.stepsAvg != null) statline(summary, t('Steps'), t('{n} a day', { n: num(month.stepsAvg) }));
  card.appendChild(summary);

  if (client.goal) {
    const goal = client.goal;
    card.appendChild(el('p', 'muted',
      t('Goal {kcal} kcal · {protein}p / {fat}f / {carbs}c',
        { kcal: num(goal.calories), protein: goal.proteinG, fat: goal.fatG, carbs: goal.carbsG })));
  }

  head.appendChild(card);
}

function renderWeeks(client, unit) {
  const node = $('#client-weeks');
  node.innerHTML = '';
  const weeks = weeklyBuckets(client, 8).filter((w) =>
    w.sessions || w.foodDays);

  if (!weeks.length) {
    node.appendChild(el('p', 'muted', t('Nothing logged in the last eight weeks.')));
    return;
  }

  // Steps only earn a column when the client's phone is actually reporting
  // them — an empty column on every row is worse than no column.
  const anySteps = weeks.some((w) => w.stepsAvg != null);

  const rows = weeks.reverse().map((w) => [
    `${shortDate(w.start)}–${shortDate(w.end)}`,
    w.sessions,
    w.sets,
    w.volume ? num(fromLb(w.volume, unit)) : null,
    w.kcalAvg != null ? num(w.kcalAvg) : null,
    w.proteinAvg != null
      ? { text: w.proteinAvg,
          cls: client.goal && w.proteinAvg < client.goal.proteinG * 0.9 ? 'under' : null }
      : null,
    ...(anySteps ? [w.stepsAvg != null ? num(w.stepsAvg) : null] : []),
    w.foodDays ? `${w.foodDays}/7` : null,
  ]);

  const headers = [t('Week'), t('Sess'), t('Sets'), t('Vol {unit}', { unit }), 'kcal', t('Prot')];
  if (anySteps) headers.push(t('Steps'));
  headers.push(t('Logged'));

  table(node, headers, rows);
}

function renderVolumeChart(client, unit) {
  const weeks = weeklyBuckets(client, 12);
  const series = [
    { label: t('Weekly volume ({unit})', { unit }), color: CHART.volume,
      values: weeks.map((w) => (w.sessions ? Math.round(fromLb(w.volume, unit)) : null)) },
  ];
  drawChart($('#chart-volume'), series, weeks.map((w) => w.end));
  legend($('#legend-volume'), series);
}

function renderFuel(client) {
  const stats = $('#client-fuel-stats');
  stats.innerHTML = '';
  const days = lastNDays(28);
  const goal = client.goal;

  const kcal = days.map((k) => {
    const day = client.days[k];
    return hasFood(day) ? day.foodTotals.calories : null;
  });
  const protein = days.map((k) => {
    const day = client.days[k];
    return hasFood(day) ? day.foodTotals.proteinG : null;
  });

  const month = windowStats(client, 28);
  if (month.foodDays) {
    statline(stats, t('Days logged'), t('{n} of the last 28', { n: month.foodDays }));
    statline(stats, t('Calories'), goal
      ? t('{n} a day vs {goal} target', { n: num(month.kcalAvg), goal: num(goal.calories) })
      : t('{n} a day', { n: num(month.kcalAvg) }));
    statline(stats, t('Protein'), goal
      ? t('{n} g vs {goal} g target', { n: month.proteinAvg, goal: goal.proteinG })
      : t('{n} g a day', { n: month.proteinAvg }));
    if (month.proteinHitRate != null) {
      statline(stats, t('Protein on target'),
        t('{pct}% of logged days', { pct: Math.round(month.proteinHitRate * 100) }));
    }
  } else {
    stats.appendChild(el('p', 'muted', t('No food logged in the last four weeks.')));
  }

  renderNutrientDetails(client, stats);

  const series = [
    { label: t('Calories'), color: CHART.calories, values: kcal },
    { label: t('Protein (g)'), color: CHART.protein, values: protein },
  ];
  if (goal) {
    series.push({ label: t('Calorie target'), color: CHART.goal, dashed: true,
      values: days.map(() => goal.calories) });
  }
  drawChart($('#chart-fuel'), series, days);
  legend($('#legend-fuel'), series);
}

/* Saturated fat, sugar and sodium: the newest day that recorded any, then
 * averages over the last week and four weeks counting only the days that
 * recorded each. No goal exists for them, so no target and no bar. */
function renderNutrientDetails(client, parent) {
  const block = (heading, lines) => {
    if (!lines.length) return;
    parent.appendChild(el('p', 'nutrient-heading', heading));
    lines.forEach((line) => statline(parent, line.label, line.value));
  };
  const latest = dayKeys(client).filter((k) => client.days[k].nutrientTotals).pop();
  if (latest) {
    block(t('Latest day recorded, {date}', { date: shortDate(latest) }),
      CoachNutrients.dayLines(client.days[latest].nutrientTotals));
  }
  const windowTotals = (span) => lastNDays(span)
    .map((k) => client.days[k] && client.days[k].nutrientTotals);
  block(t('Last 7 days, average'),
    CoachNutrients.averages(windowTotals(7)).map((a) => CoachNutrients.averageLine(a)));
  block(t('Last 4 weeks, average'),
    CoachNutrients.averages(windowTotals(28)).map((a) => CoachNutrients.averageLine(a)));
}

function renderBodyweight(client, unit) {
  const node = $('#client-weight');
  node.innerHTML = '';
  const series = bodyweightSeries(client);

  if (series.length < 2) {
    node.appendChild(el('p', 'muted', series.length
      ? t('One reading: {weight}. Trend needs a second.', { weight: weightText(series[0].lb, unit) })
      : t('No bodyweight logged.')));
    return;
  }

  const latest = series[series.length - 1];
  const monthAgo = shiftKey(todayKey(), -28);
  const baseline = series.filter((p) => p.key <= monthAgo).pop() || series[0];
  const change = fromLb(latest.lb - baseline.lb, unit);
  const delta = deltaText(change, unit, true);

  statline(node, t('Now'), t('{weight} on {date}', { weight: weightText(latest.lb, unit), date: shortDate(latest.key) }));
  const row = el('div', 'statline');
  row.appendChild(el('span', null, t('Since {date}', { date: shortDate(baseline.key) })));
  row.appendChild(el('span', 'delta ' + delta.cls, delta.text));
  node.appendChild(row);

  const canvas = el('canvas');
  canvas.setAttribute('height', '130');
  node.appendChild(canvas);
  const keys = series.map((p) => p.key);
  drawChart(canvas, [{
    label: t('Bodyweight'), color: CHART.weight, zoom: true,
    values: series.map((p) => fromLb(p.lb, unit)),
  }], keys);
}

/* Tape measurements, beside body weight, when any day the client sent has
 * them: the latest per site and the earliest beside it, in their unit. Shown,
 * never graded -- each line is plain text, with nothing saying which way it
 * went (tape.js). */
function renderTape(client, unit) {
  const node = $('#client-tape');
  node.innerHTML = '';
  const lines = CoachTape.lines(client.days, unit, shortDate);
  $('#client-tape-panel').classList.toggle('hidden', !lines.length);
  lines.forEach((line) => node.appendChild(el('p', 'tapeline', line)));
}

function renderLifts(client, unit) {
  const chips = $('#lift-chips');
  const card = $('#lift-card');
  chips.innerHTML = '';
  card.innerHTML = '';

  const lifts = exerciseIndex(client);
  if (!lifts.length) {
    card.appendChild(el('p', 'muted', t('No training logged yet.')));
    return;
  }
  if (!lifts.some((l) => l.id === openLiftId)) openLiftId = lifts[0].id;

  // Through chipRow like every other chip row, so the chosen lift is said and
  // not only drawn; the re-render would drop focus to the page, so it goes
  // back to the chip that is now on.
  chipRow(chips, lifts.slice(0, 24), (l) => l.id === openLiftId, (l) => {
    openLiftId = l.id;
    renderLifts(client, unit);
    const on = $('#lift-chips [aria-pressed="true"]');
    if (on) on.focus({ preventScroll: true });
  });

  const lift = lifts.find((l) => l.id === openLiftId);

  /* One session's sets, as a point on a line. Epley on the best working set,
   * which is `estimatedOneRepMax` -- the same rule that has always drawn this
   * chart, so the imbalance figure below and the lines above are read off the
   * same numbers. */
  const summarise = (sets) => {
    const best = sets.map(estimatedOneRepMax).filter(Boolean);
    const heaviest = sets.filter((s) => !s.warmup && s.weightLb)
      .sort((a, b) => b.weightLb - a.weightLb)[0];
    return {
      e1rm: best.length ? Math.max(...best) : null,
      top: heaviest || null,
      sets: sets.filter((s) => !s.warmup).length,
    };
  };

  /* Left, right and unmarked as separate series, keyed name|equipment|side.
   * Reading the side bits and then charting as before is worse than ignoring
   * them, because the two limbs are genuinely interleaved and the line
   * zig-zags between them set for set -- the same bug `name|equipment` was
   * introduced to fix for a cable pulldown against a machine one. */
  const series = CoachSides.splitSessions(lift.name, lift.equipment,
    lift.days.map(({ key, ex }) => ({ key, sets: ex.sets })), summarise);
  const sided = series.length > 1 || (series[0] && series[0].side !== null);
  const seriesColour = (side) => (
    side === CoachSides.LEFT ? CHART.e1rm
      : side === CoachSides.RIGHT ? 'var(--accent)'
        : sided ? 'var(--muted)' : CHART.e1rm);

  series.forEach((s) => {
    const withE1rm = s.points.filter((p) => p.e1rm != null);
    if (withE1rm.length < 2) return;
    const first = withE1rm[0], last = withE1rm[withE1rm.length - 1];
    const delta = deltaText(fromLb(last.e1rm - first.e1rm, unit), unit);
    const row = el('div', 'statline');
    row.appendChild(el('span', null, sided
      ? t('{side} estimated 1RM since {date}', { side: s.label, date: shortDate(first.key) })
      : t('Estimated 1RM since {date}', { date: shortDate(first.key) })));
    row.appendChild(el('span', 'delta ' + delta.cls, delta.text));
    card.appendChild(row);
  });

  /* The gap between the sides, and whether it is moving. Shown, never
   * targeted: no threshold, no colour, no advice. A two-sided lift has no
   * sides and no figure. */
  const left = series.find((s) => s.side === CoachSides.LEFT);
  const right = series.find((s) => s.side === CoachSides.RIGHT);
  if (left && right) {
    const result = CoachSides.imbalance(
      left.points.map((p) => p.e1rm), right.points.map((p) => p.e1rm));
    const lines = CoachSides.imbalanceLines(result);
    statline(card, t('Imbalance'), lines.headline);
    card.appendChild(el('p', 'muted', lines.detail));
  }

  const allPoints = series.flatMap((s) => s.points);
  const best = allPoints.filter((p) => p.top)
    .sort((a, b) => b.top.weightLb - a.top.weightLb)[0];
  if (best) {
    const mark = CoachSides.label(best.side);
    statline(card, t('Heaviest set'), t('{set} on {date}', {
      set: `${weightText(best.top.weightLb, unit)} × ${best.top.reps}${mark ? ' ' + mark : ''}`,
      date: shortDate(best.key),
    }));
  }

  // One x-axis for every series, so the two limbs line up session for session
  // and a day trained on one side alone leaves a gap in the other's line
  // rather than a zero.
  const labels = lift.days.map((d) => d.key);
  const plotted = series
    .map((s) => {
      const byKey = new Map(s.points.map((p) => [p.key, p]));
      return {
        label: sided ? s.label : 'e1RM',
        color: seriesColour(s.side),
        zoom: true,
        values: labels.map((k) => {
          const point = byKey.get(k);
          return point && point.e1rm != null ? Math.round(fromLb(point.e1rm, unit)) : null;
        }),
      };
    })
    .filter((s) => s.values.filter((v) => v != null).length >= 2);

  if (plotted.length) {
    const canvas = el('canvas');
    canvas.setAttribute('height', '130');
    card.appendChild(canvas);
    drawChart(canvas, plotted, labels);
    if (sided) {
      // Built here rather than sitting in index.html, because the card is
      // rebuilt from empty on every render and a lift with no sides has no
      // legend to show.
      const legendRow = el('div', 'legend');
      legend(legendRow, plotted);
      card.appendChild(legendRow);
    }
  }

  // Up to six sessions per side, newest first, so two limbs get six each
  // rather than three.
  const recent = series.flatMap((s) => s.points.slice(-6))
    .sort((a, b) => a.key.localeCompare(b.key)).reverse()
    .map((p) => [
      shortDate(p.key),
      ...(sided ? [CoachSides.longLabel(p.side)] : []),
      p.sets,
      p.top ? `${num(fromLb(p.top.weightLb, unit))} × ${p.top.reps}` : null,
      p.e1rm ? num(fromLb(p.e1rm, unit)) : null,
    ]);
  const wrap = el('div', 'scroll-x');
  table(wrap, [t('Date'), ...(sided ? [t('Side')] : []), t('Sets'), t('Top set'), `e1RM ${unit}`], recent);
  card.appendChild(wrap);
}

/** How a set reads back: "185 × 5 L", "185 × 5 @8", "400 m in 1:30". */
function setText(set, unit) {
  const bits = [];
  if (set.weightLb != null && set.reps != null) {
    bits.push(`${num(fromLb(set.weightLb, unit))} × ${set.reps}`);
  } else if (set.reps != null) {
    bits.push(t('{n} reps', { n: set.reps }));
  } else if (set.weightLb != null) {
    bits.push(weightText(set.weightLb, unit));
  }
  if (set.distanceM != null) bits.push(`${num(set.distanceM)} m`);
  if (set.durationSec != null) {
    const m = Math.floor(set.durationSec / 60);
    bits.push(m ? `${m}:${pad2(set.durationSec % 60)}` : `${set.durationSec}s`);
  }
  // The side rides on the first bit -- "185 × 5 L", not "185 × 5 · L" -- so
  // it reads as part of the set rather than as another measurement of it. A
  // set with no side says nothing: absent is both, and always has been.
  const mark = CoachSides.label(set);
  if (mark) {
    if (bits.length) bits[0] += ` ${mark}`;
    else bits.push(mark);
  }
  // "@8", or "RIR 2" when the coach reads effort as RIR (effort.js).
  if (set.rpe != null) bits.push(CoachEffort.inline(set.rpe, CoachEffort.scale()));
  if (set.warmup) bits.push(t('warm-up'));
  return bits.join(' · ') || '—';
}

/* ---------------- booked ----------------
 *
 * What the coach booked, beside what the client logged. The rules -- which
 * day joins which, which lift answers which, and every sentence on screen --
 * are plan-log.js, which node tests; this draws what it returns and decides
 * nothing of its own.
 *
 * It sits here, above Sessions and below the summary cards, because Train is
 * where a coach writes and the client page is where a coach reads, and this
 * is reading. Absent entirely for a client never sent a plan: plans sent
 * before this existed cannot be reconstructed, and a line saying so is a line
 * every coach reads once and never again.
 *
 * **Counting, never grading.** Every day row is the same weight and the same
 * colour, whichever of the four states it is in. The nearest precedent in
 * this file goes the other way -- the Weeks table puts an `.under` class on a
 * protein average below 90% of goal -- and this deliberately does not follow
 * it. A macro goal is a number on a dial; a booked day nobody logged is a
 * person's week.
 */

let bookedMode = 'day';

/* One block of the card, drawn as it always was and **said as one
 * sentence**.
 *
 * `plan-log.js` composes the sentence; this only decides how a browser is
 * told to use it. There is no attribute that means "read these five lines as
 * one thing": `aria-label` on a plain `div` is not exposed, and `role="text"`
 * is one engine's extension. What is universal is hiding the drawn lines from
 * the accessibility tree and putting the sentence beside them in an element
 * that takes no space -- so the card looks byte for byte the same and reads
 * as English.
 */
function saidLine(parent, cls, text, sentence) {
  saidAs(parent, sentence, (into) => into.appendChild(el('div', cls, text)));
}

function saidAs(parent, sentence, draw) {
  if (sentence) parent.appendChild(el('span', 'sronly', sentence));
  const shown = el('div', 'saidabove');
  if (sentence) shown.setAttribute('aria-hidden', 'true');
  draw(shown);
  parent.appendChild(shown);
}

function bookedSets(parent, row) {
  const line = el('div', 'setline');
  line.appendChild(el('b', null, row.label + ' '));
  row.groups.forEach((group) => {
    const span = el('span', 'sidegroup');
    if (group.label) span.appendChild(el('b', null, group.label + ' '));
    span.appendChild(document.createTextNode(group.text));
    line.appendChild(span);
  });
  // "each side" is a clause on what was asked for, not a set: the groups
  // above are three rows and this is what makes them six.
  if (row.suffix) line.appendChild(document.createTextNode(row.suffix));
  parent.appendChild(line);
}

/* The heading stays a heading -- it is how a screen reader jumps between
 * lifts -- and everything under it is one announcement, so "Asked 225 x 5 ..."
 * and "Logged 225 x 5 ..." arrive as the comparison they are rather than as
 * two lists of numbers a reader has to hold in their head. */
function bookedExercise(parent, ex) {
  const block = el('div', 'exercise');
  const heading = el('h3', null, ex.title);
  // The written title carries " · each side" and " · not logged"; the same
  // clauses, said.
  heading.setAttribute('aria-label', CoachPlanLog.plainly(ex.title));
  block.appendChild(heading);
  saidAs(block, ex.spokenDetail, (into) => {
    if (ex.sideLine) into.appendChild(el('div', 'setline muted', ex.sideLine));
    if (ex.countLine) into.appendChild(el('div', 'setline muted', ex.countLine));
    if (ex.asked) bookedSets(into, ex.asked);
    if (ex.logged) bookedSets(into, ex.logged);
    if (ex.substitution) into.appendChild(el('div', 'setline muted', ex.substitution));
  });
  parent.appendChild(block);
}

function bookedAlsoLogged(parent, list) {
  if (!list.length) return;
  const block = el('div', 'exercise');
  block.appendChild(el('h3', null, t('Also logged')));
  list.forEach((ex) => saidLine(block, 'setline', ex.text, ex.spoken));
  parent.appendChild(block);
}

/* The meals a day booked, and what the log holds at each slot.
 *
 * Two separate statements, never one: the bold row is Coach's own record of
 * what it booked, the muted row under it is what the client's log holds at
 * that meal, and nothing anywhere says they are the same dish. The context
 * line above them all is what stops "Nothing logged at lunch" being read as
 * "they ate nothing" -- see plan-log.js's MEAL_NOTE, which sits under the
 * card saying so in words.
 */
function bookedMeals(parent, day) {
  if (!day.meals.length) return;
  const block = el('div', 'exercise');
  block.appendChild(el('h3', null, t('Meals')));
  if (day.foodContext) {
    saidLine(block, 'setline muted', day.foodContext, day.spokenFoodContext);
  }
  day.meals.forEach((meal) => {
    const row = el('div', 'mealrow');
    // The booked row and the logged row stay two statements, said as two --
    // the card exists to not claim they are the same dish, and one
    // announcement joining them would claim exactly that.
    saidAs(row, meal.spokenTitle, (into) => {
      const booked = el('div', 'setline');
      booked.appendChild(el('b', null, meal.title));
      into.appendChild(booked);
    });
    if (meal.logged) saidLine(row, 'setline muted', meal.logged, meal.spokenLogged);
    block.appendChild(row);
  });
  parent.appendChild(block);
}

function bookedDay(parent, day) {
  const has = day.exercises.length || day.alsoLogged.length || day.meals.length;
  if (!has) {
    // A day with nothing under it is the same line in the same weight, just
    // without a disclosure triangle.
    saidAs(parent, day.spoken, (into) =>
      into.appendChild(el('div', 'bookedday flat', day.text)));
    return;
  }
  const details = el('details', 'session booked');
  const summary = el('summary');
  // One name for the row, not four fragments. `<details>` says open and
  // closed by itself, which is why this card needs nothing added for that.
  summary.setAttribute('aria-label', day.spoken);
  const shown = el('div', 'bookedday', day.text);
  shown.setAttribute('aria-hidden', 'true');
  summary.appendChild(shown);
  details.appendChild(summary);
  const body = el('div', 'body');
  day.exercises.forEach((ex) => bookedExercise(body, ex));
  bookedAlsoLogged(body, day.alsoLogged);
  bookedMeals(body, day);
  details.appendChild(body);
  parent.appendChild(details);
}

function renderBooked(client, unit) {
  const node = $('#client-booked');
  const heading = $('#client-booked-heading');
  const modes = $('#client-booked-modes');
  node.innerHTML = '';

  const result = CoachPlanLog.compare({
    clientId: client.id,
    sentPlans,
    days: client.days,
    coverage: client.coverage,
    unit,
    weeks: 8,
  });

  if (!result.groups.length) {
    heading.classList.add('hidden');
    modes.classList.add('hidden');
    modes.innerHTML = '';
    return;
  }
  heading.classList.remove('hidden');
  // By lift is about lifts. A send that booked only meals has none, so the
  // chip would open an empty card -- one mode is no choice, so no chips.
  const modeList = [{ label: t('By day'), v: 'day' }];
  if (result.byLift.length) modeList.push({ label: t('By lift'), v: 'lift' });
  const mode = result.byLift.length ? bookedMode : 'day';
  if (modeList.length > 1) {
    modes.classList.remove('hidden');
    chipRow(modes, modeList,
      (i) => i.v === mode,
      (i) => { bookedMode = i.v; renderBooked(client, unit); });
  } else {
    modes.classList.add('hidden');
    modes.innerHTML = '';
  }

  if (mode === 'lift') {
    result.byLift.forEach((lift) => {
      const card = el('div', 'card');
      card.appendChild(el('strong', 'cardtitle', lift.title));
      lift.entries.forEach((entry) => {
        const ex = entry.exercise;
        const block = el('div', 'exercise');
        const when = el('h3', null, entry.when);
        when.setAttribute('aria-label', entry.spokenWhen);
        block.appendChild(when);
        saidAs(block, ex.spoken, (into) => {
          // A day with nothing logged against this lift says so in the rule's
          // own words -- "not logged" on a day the client sent, "outside the
          // log they sent" on a day they did not.
          if (ex.state !== 'logged') into.appendChild(el('div', 'setline', ex.title));
          if (ex.sideLine) into.appendChild(el('div', 'setline muted', ex.sideLine));
          if (ex.countLine) into.appendChild(el('div', 'setline muted', ex.countLine));
          if (ex.asked) bookedSets(into, ex.asked);
          if (ex.logged) bookedSets(into, ex.logged);
          if (ex.substitution) into.appendChild(el('div', 'setline muted', ex.substitution));
        });
        card.appendChild(block);
      });
      node.appendChild(card);
    });
  } else {
    result.groups.forEach((group) => {
      const card = el('div', 'card');
      const head = el('strong', 'cardtitle', group.head);
      head.setAttribute('aria-label', group.spokenHead);
      card.appendChild(head);
      group.days.forEach((day) => bookedDay(card, day));
      node.appendChild(card);
    });
  }

  // What a meal row does not claim, once, under the card that has one.
  if (result.mealFooter) node.appendChild(el('p', 'muted small', result.mealFooter));
  // Permanently, whatever is above it: Coach knows what it put on a
  // clipboard and nothing after that.
  node.appendChild(el('p', 'muted small', result.footer));
}

function renderSessions(client, unit) {
  const node = $('#session-log');
  node.innerHTML = '';

  const keys = dayKeys(client).filter((k) =>
    hasTraining(client.days[k]) || hasFood(client.days[k]) || hasOutdoor(client.days[k]));
  if (!keys.length) {
    node.appendChild(el('p', 'muted', t('Nothing logged yet.')));
    return;
  }

  keys.reverse().slice(0, 40).forEach((key) => {
    const day = client.days[key];
    const details = el('details', 'session');
    const summary = el('summary');
    const left = el('div');
    left.appendChild(el('div', null,
      `${shortDate(key)}${day.name ? ' · ' + day.name : ''}`));
    const parts = [];
    if (hasTraining(day)) parts.push(t('{n} sets · {volume}', { n: daySets(day), volume: weightText(dayVolume(day), unit) }));
    if (hasFood(day)) parts.push(t('{kcal} kcal · {protein}g protein', { kcal: num(day.foodTotals.calories), protein: day.foodTotals.proteinG }));
    if (hasOutdoor(day)) {
      parts.push(day.outdoor.map((a) => `${t(CoachRoute.typeLabel(a.type))} ${CoachRoute.distanceText(a.distanceM, CoachRoute.distanceUnit(unit))}`).join(', '));
    }
    left.appendChild(el('div', 'muted', parts.join('  ·  ')));
    summary.appendChild(left);
    if (day.focus) summary.appendChild(el('span', 'pill', day.focus.toLowerCase()));
    details.appendChild(summary);

    const body = el('div', 'body');
    (day.exercises || []).forEach((ex) => {
      const block = el('div', 'exercise');
      block.appendChild(el('h3', null, ex.equipment ? `${ex.name} (${ex.equipment})` : ex.name));
      // "L 3 · R 2" when any set is sided, so a missed side is obvious at a
      // glance. Empty, and absent, for an ordinary two-sided lift.
      const counts = CoachSides.countsLabel(ex.sets);
      if (counts) block.appendChild(el('div', 'setline muted', counts));
      ex.sets.forEach((set, i) => {
        const line = el('div', 'setline');
        line.appendChild(el('b', null, `${i + 1}. `));
        line.appendChild(document.createTextNode(setText(set, unit)));
        block.appendChild(line);
      });
      body.appendChild(block);
    });

    // The day's saturated fat, sugar and sodium, with coverage when partial.
    const nutrientLines = (block) => CoachNutrients.dayLines(day.nutrientTotals)
      .forEach((line) => block.appendChild(el('div', 'setline', line.text)));

    if (day.food && day.food.length) {
      const block = el('div', 'exercise');
      block.appendChild(el('h3', null, t('Food')));
      day.food.forEach((entry) => {
        const line = el('div', 'setline');
        line.appendChild(el('b', null, entry.name));
        line.appendChild(document.createTextNode(' — '
          + t('{kcal} kcal, {protein}g protein', {
            kcal: num(entry.calories * entry.servings),
            protein: Math.round(entry.proteinG * entry.servings),
          })
          + (entry.meal ? ` · ${t(entry.meal)}` : '')));
        block.appendChild(line);
        const detail = CoachNutrients.foodLine(entry);
        if (detail) block.appendChild(el('div', 'setline muted', detail));
      });
      nutrientLines(block);
      body.appendChild(block);
    } else if (hasFood(day)) {
      const block = el('div', 'exercise');
      block.appendChild(el('h3', null, t('Food')));
      const totals = day.foodTotals;
      block.appendChild(el('div', 'setline',
        t('{kcal} kcal · {protein}p / {fat}f / {carbs}c / {fiber} fiber', {
          kcal: num(totals.calories), protein: totals.proteinG, fat: totals.fatG,
          carbs: totals.carbsG, fiber: totals.fiberG,
        })));
      nutrientLines(block);
      block.appendChild(el('p', 'muted',
        t('Daily totals only — ask them to switch on itemized food in LIFT if you want the detail.')));
      body.appendChild(block);
    }

    if (day.steps != null) body.appendChild(el('p', 'muted', t('{n} steps', { n: num(day.steps) })));

    details.appendChild(body);
    node.appendChild(details);
  });
}

/* ---------------- connect ---------------- */

function inviteText() {
  const name = settings.name.trim() || t('your coach');
  const email = settings.email.trim() || t('<your email address>');
  // One string, line breaks and all, so a translation can rewrap it.
  return t('Hi — I use LIFT to keep an eye on your training and eating between sessions.\n'
    + '\n'
    + 'One-time setup, takes a minute:\n'
    + '1. Open LIFT and go to Settings.\n'
    + '2. Under "Coach", put in {email} and tap Save.\n'
    + '\n'
    + 'From then on, whenever you want me to look at your training:\n'
    + 'tap "Send to Coach" on the home screen, then hit Send when your\n'
    + 'email opens. It fills itself in — there is nothing to type or attach.\n'
    + '\n'
    + 'Once a week is plenty.\n'
    + '\n'
    + '— {name}', { name, email });
}

function renderConnect() {
  renderMaps();
  $('#coach-name').value = settings.name;
  $('#coach-email').value = settings.email;
  $('#invite-text').textContent = inviteText();

  // Every store the backup carries, so the size shown matches what a backup
  // would actually hold. Read through localStorage rather than the live
  // arrays: render() runs at module scope before `recipes` and `workouts`
  // are initialised, and every mutation persists immediately anyway.
  const stored = (key) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (e) { return []; }
  };
  const keys = [KEY.clients, COOK_KEY.recipes, COOK_KEY.plans, COOK_KEY.roadPicks,
    TRAIN_KEY.workouts, TRAIN_KEY.sessions, PLAN_KEY.sentPlans,
    SHOP_KEY.items, SHOP_KEY.notes];
  const bytes = keys.reduce(
    (total, key) => total + new Blob([localStorage.getItem(key) || '']).size, 0);
  const recipeCount = stored(COOK_KEY.recipes).length;
  const workoutCount = stored(TRAIN_KEY.workouts).length;
  const library = recipeCount + workoutCount;
  $('#storage-note').textContent = clients.length || library
    ? t('{clients}, {recipes} and {workouts} stored here, {kb} KB. This lives in this '
      + 'browser only — clearing site data wipes it, so keep a backup.', {
      clients: tn(clients.length, '{n} client', '{n} clients'),
      recipes: tn(recipeCount, '{n} recipe', '{n} recipes'),
      workouts: tn(workoutCount, '{n} workout', '{n} workouts'),
      kb: (bytes / 1024).toFixed(0),
    })
    : t('Nothing stored yet.');
}

/* ---------------- incoming link ---------------- */

let pending = null;

function showIncoming(payload) {
  const incoming = expand(payload);
  pending = incoming;

  const existing = clients.find((c) => c.id === incoming.id);
  const body = $('#incoming-body');
  body.innerHTML = '';

  body.appendChild(el('p', 'big', incoming.name));

  const dayCount = Object.keys(incoming.days).length;
  const trainingDays = Object.values(incoming.days).filter(hasTraining).length;
  body.appendChild(el('p', null, tn(dayCount,
    'Sent {from} – {to}: {n} logged day, {training} with training.',
    'Sent {from} – {to}: {n} logged days, {training} with training.', {
      from: shortDate(incoming.coverage[0]), to: shortDate(incoming.coverage[1]),
      training: trainingDays,
    })));

  body.appendChild(el('p', 'muted', existing
    ? t('Already on your roster — last heard from {ago}. '
      + 'Days in this window will be replaced with what they just sent.',
    { ago: agoLabel(dateKey(new Date(existing.receivedAt))) })
    : t('New client. They will be added to your roster.')));

  $('#incoming-save').textContent = existing
    ? t('Update {name}', { name: incoming.name.split(' ')[0] }) : t('Add to roster');
  $('#incoming').classList.remove('hidden');
  window.scrollTo(0, 0);
}

function showLinkError(error) {
  const body = $('#incoming-body');
  body.innerHTML = '';
  body.appendChild(el('p', 'big', t("Couldn't read that link")));
  body.appendChild(el('p', null, error.message));
  body.appendChild(el('p', 'muted',
    t('Mail apps sometimes break long links across lines. Copying the link from '
    + 'the bottom of the email and pasting it into the box on the Roster tab '
    + 'usually works.')));
  pending = null;
  $('#incoming-save').textContent = t('Add to roster');
  $('#incoming').classList.remove('hidden');
}

/* The fragment is cleared as soon as it is read. It keeps a refresh from
 * re-importing, and keeps a client's log out of the address bar and out of
 * whatever the browser syncs. */
function clearFragment() {
  history.replaceState(null, '', location.pathname + location.search);
}

async function consume(text) {
  try {
    const payload = await decodeLink(text);
    showIncoming(payload);
  } catch (error) {
    showLinkError(error);
  }
}

/* A log link or a recipe link, told apart by prefix before either is decoded:
 * a log link's fragment opens with its version number (`1z`, `1u`), a recipe
 * link's with `r1` (recipe-link.js). Every way a link reaches the page -- the
 * address on load, a fragment change, the paste box -- comes through here, so
 * neither decoder is ever handed the other's link. */
function consumeAny(text) {
  if (CoachRecipeLink.isRecipeLink(text)) consumeRecipeLink(text);
  else consume(text);
}

/* ---------------- backup ---------------- */

function saveBackup() {
  // v2 adds the four library stores. v1 carried only clients and settings,
  // which meant every recipe and workout a coach had ever written was absent
  // from their own backup -- silently, while the Connect tab told them a
  // backup was enough to survive clearing site data.
  //
  // `side` is a named field here, not SHARE-FORMAT's flags bits: a backup is
  // read by people and by three Coach builds, and has to survive a reader that
  // does not know the field. Normalised on the way out so the file never
  // carries a spelling this app would not read back, and omitted entirely when
  // a set is two-sided -- absent is how "both" is written (BACKUP-FORMAT.md).
  clients.forEach(CoachSides.normaliseClient);
  // A prescription's sides follow the same rule: `eachSide: true` on an
  // exercise done each side, omitted when not, and `side` on a set that names
  // one, omitted when both. Set types too: `group` on an exercise in a
  // superset or circuit and `kind` on a drop or rest-pause set, each omitted
  // otherwise. See prescriptions.js.
  workouts.forEach(CoachPrescriptions.normaliseWorkout);
  // Road picks are a map of client id to item ids, not a list of rows with
  // ids of their own, so they are written as they are stored rather than
  // merged by id on the way back in. See restoreLibrary.
  // Sent plans ride as rows with ids of their own, so they merge by id the
  // way recipes and workouts do. Omitted when there are none, so a coach who
  // has never sent a plan writes the file they always did.
  const payload = { v: 2, clients, settings, recipes, plans, workouts, sessions,
    roadPicks };
  if (sentPlans.length) payload.sentPlans = sentPlans;
  // The shopping list's added items and notes, each with its client, left
  // out when there are none. Ticks are not written: they mark one week's
  // shop (BACKUP-FORMAT.md).
  const items = CoachShopping.backupItems(shoppingItems);
  const notes = CoachShopping.backupNotes(shoppingNotes);
  if (items) payload.shoppingItems = items;
  if (notes) payload.shoppingNotes = notes;
  const blob = new Blob([JSON.stringify(payload, null, 1)],
    { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = `lift-coach-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Merge the four library stores out of a v2 backup, by id, additively --
 *  the same rule the roster uses, for the same reason: an older backup must
 *  never delete newer work sitting on this device. Returns a fragment for
 *  the restore message, empty when the file carried no library (v1). */
function restoreLibrary(parsed) {
  const stores = [
    ['recipes', recipes, (n) => tn(n, '{n} recipe', '{n} recipes')],
    ['plans', plans, (n) => tn(n, '{n} planned meal', '{n} planned meals')],
    ['workouts', workouts, (n) => tn(n, '{n} workout', '{n} workouts')],
    ['sessions', sessions, (n) => tn(n, '{n} scheduled session', '{n} scheduled sessions')],
  ];
  const added = [];
  // Tags first: a recipe already here keeps its own and gains the file's,
  // ignoring case, before the merge below skips it for having the same id.
  // Nothing is removed, and a file from before tags changes nothing
  // (recipe-tags.js, BACKUP-FORMAT.md).
  CoachRecipeTags.restore(recipes, parsed.recipes);
  stores.forEach(([key, target, noun]) => {
    if (!Array.isArray(parsed[key])) return;
    let n = 0;
    parsed[key].forEach((item) => {
      // A workout from a file written before sides or set types has none of
      // their fields and restores as it always did; an unknown side string
      // reads as both, an unknown kind as straight, a junk group as none.
      if (key === 'workouts') CoachPrescriptions.normaliseWorkout(item);
      if (item && item.id && !target.some((existing) => existing.id === item.id)) {
        target.push(item);
        n += 1;
      }
    });
    if (n) added.push(noun(n));
  });
  // Road picks: one list per client, so "merge by id" has nothing to key on.
  // A client this device already has picks for keeps them -- an older backup
  // must never delete newer work -- and a client it has none for takes the
  // file's. A file written before road picks has no key at all and changes
  // nothing.
  if (parsed.roadPicks && typeof parsed.roadPicks === 'object') {
    let picked = 0;
    Object.keys(parsed.roadPicks).forEach((clientId) => {
      if (picksFor(clientId).length) return;
      const list = CoachRoadPicks.normalise(parsed.roadPicks[clientId]);
      if (!list.length) return;
      roadPicks[clientId] = list;
      picked += list.length;
    });
    if (picked) added.push(tn(picked, '{n} road pick', '{n} road picks'));
    save(COOK_KEY.roadPicks, roadPicks);
  }

  // Sent plans: rows with ids, merged by id and never deleted by an older
  // file -- the library half's rule. A file written before sent plans existed
  // has no key at all and changes nothing.
  const sent = CoachPlanLog.mergeBackup(sentPlans, parsed.sentPlans);
  sentPlans = sent.rows;
  if (sent.added) added.push(tn(sent.added, '{n} sent plan', '{n} sent plans'));
  save(PLAN_KEY.sentPlans, sentPlans);

  // Shopping items merge by id and notes on (key, clientId), this device's
  // copy winning both ways, and an older file never deletes either. Then
  // anything whose client is not on this device goes, with its ticks.
  const items = CoachShopping.mergeItems(shoppingItems, parsed.shoppingItems, Date.now());
  const notes = CoachShopping.mergeNotes(shoppingNotes, parsed.shoppingNotes);
  const swept = CoachShopping.sweep(items.rows, notes.rows, shoppingTicks,
    clients.map((c) => c.id));
  // Counted after the sweep, so a row made for a client who is not here is
  // not reported as restored.
  const newItems = swept.items.filter((i) => !shoppingItems.includes(i)).length;
  const newNotes = swept.notes.filter((n) => !shoppingNotes.includes(n)).length;
  shoppingItems = swept.items;
  shoppingNotes = swept.notes;
  shoppingTicks = swept.ticks;
  saveShopping();
  if (newItems) added.push(tn(newItems, '{n} shopping item', '{n} shopping items'));
  if (newNotes) added.push(tn(newNotes, '{n} shopping note', '{n} shopping notes'));

  save(COOK_KEY.recipes, recipes);
  save(COOK_KEY.plans, plans);
  save(TRAIN_KEY.workouts, workouts);
  save(TRAIN_KEY.sessions, sessions);
  return added.length ? t(', plus {list}', { list: added.join(', ') }) : '';
}

function loadBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || !Array.isArray(parsed.clients)) throw new Error('not a backup');
      // Restoring adds to the roster rather than replacing it, so pulling an
      // old backup onto a working device can't lose the newer clients on it.
      parsed.clients.forEach((client) => {
        // A side another app spelt differently -- "Both", "L", null, a field
        // from a format nobody here knows -- reads as both rather than
        // failing the import, and a file written before per-limb logging has
        // no `side` anywhere and restores exactly as it always did.
        CoachSides.normaliseClient(client);
        // Tape another build wrote: a site nobody knows, or a value that is
        // not a number above 0, drops only itself (BACKUP-FORMAT.md).
        CoachTape.normaliseClient(client);
        const existing = clients.find((c) => c.id === client.id);
        if (!existing) clients.push(client);
        else Object.assign(existing.days, client.days);
      });
      persist();

      // v1 files have no library at all; absent stays absent rather than
      // wiping what is on this device.
      const restored = restoreLibrary(parsed);
      render();
      // English keeps its "client(s)", as it always read; Spanish gets a form.
      alert(tn(parsed.clients.length, 'Restored {n} client(s){restored}.',
        'Restored {n} client(s){restored}.', { restored }));
    } catch (e) {
      alert(t("That file isn't a LIFT Coach backup."));
    }
  };
  reader.readAsText(file);
}

/* ---------------- sample client ---------------- */

/* Enough shape to show what the screens do before a real client has sent
 * anything. Removed like any other client. */
function sampleClient() {
  const days = {};
  const lifts = [
    ['Back Squat', 'Barbell', 285], ['Bench Press', 'Barbell', 205],
    ['Deadlift', 'Barbell', 345], ['Overhead Press', 'Barbell', 125],
    ['Lat Pulldown', 'Cable', 140], ['Barbell Row', 'Barbell', 165],
  ];
  for (let back = 55; back >= 0; back--) {
    const key = shiftKey(todayKey(), -back);
    const day = {};
    const progress = (55 - back) / 55;

    if ([0, 1, 3, 5].includes(back % 7)) {
      const picks = lifts.slice((back % 2) * 3, (back % 2) * 3 + 3);
      day.name = back % 2 ? 'Lower' : 'Upper';
      day.focus = 'POWERLIFTING';
      day.exercises = picks.map(([name, equipment, base]) => {
        const top = Math.round((base * (0.88 + progress * 0.12)) / 5) * 5;
        return {
          name, equipment,
          sets: [
            { weightLb: Math.round(top * 0.5 / 5) * 5, reps: 8, rpe: null, durationSec: null, distanceM: null, warmup: true },
            { weightLb: top, reps: 5, rpe: 8, durationSec: null, distanceM: null, warmup: false },
            { weightLb: top, reps: 5, rpe: 8.5, durationSec: null, distanceM: null, warmup: false },
            { weightLb: Math.round(top * 0.9 / 5) * 5, reps: 8, rpe: 9, durationSec: null, distanceM: null, warmup: false },
          ],
        };
      });

      // One unilateral lift on lower days, so the two-series chart and the
      // imbalance figure are visible before a real client has sent anything.
      // The left side starts 15 lb down and closes to 5 -- an ordinary gap
      // doing an ordinary thing, which is the whole point of showing it
      // without a threshold or a colour attached.
      if (back % 2) {
        const top = Math.round((95 * (0.88 + progress * 0.12)) / 5) * 5;
        const deficit = Math.round((15 - progress * 10) / 5) * 5;
        day.exercises.push({
          name: 'Bulgarian Split Squat',
          equipment: 'Dumbbell',
          // Alternating, the way it is actually logged.
          sets: [0, 1, 2].flatMap(() => ['left', 'right'].map((side) => ({
            weightLb: side === 'left' ? top - deficit : top,
            reps: 8, rpe: 8, durationSec: null, distanceM: null,
            warmup: false, side,
          }))),
        });
      }
    }

    if (back % 9 !== 0) {   // a couple of missed days, because that is real
      const swing = ((back * 37) % 400) - 200;
      const calories = 2380 + swing;
      day.foodTotals = {
        calories,
        proteinG: 165 + ((back * 13) % 40),
        fatG: 68 + ((back * 7) % 20),
        carbsG: 225 + ((back * 11) % 60),
        fiberG: 26 + (back % 12),
      };
    }

    day.steps = 6000 + ((back * 613) % 7000);
    if (back % 7 === 0) day.bodyweightLb = Math.round((212 - progress * 6.5) * 10) / 10;
    // A tape reading every four weeks, inches, under the backup's site names.
    if (back % 28 === 0) {
      day.tape = {
        chest: Math.round((43.5 - progress * 0.5) * 4) / 4,
        waist: Math.round((36.5 - progress * 1.5) * 4) / 4,
        hips: Math.round((41 - progress * 0.75) * 4) / 4,
        leftArm: 15.25, rightArm: 15.5,
      };
    }
    days[key] = day;
  }

  return {
    id: 'sample-client',
    name: 'Sample Client',
    sex: 'male', age: 34, heightIn: 71, unit: 'lb', platform: 'web',
    goal: { calories: 2400, proteinG: 190, fatG: 70, carbsG: 220, fiberG: 34 },
    exportedAt: Date.now(),
    receivedAt: Date.now(),
    coverage: [shiftKey(todayKey(), -55), todayKey()],
    days,
  };
}

/* ---------------- render ---------------- */

function render() {
  document.body.dataset.tab = currentTab;
  if (currentTab === 'roster' || currentTab === 'client') {
    if (splitView.matches) { renderRoster(); renderClient(); }
    else if (currentTab === 'roster') renderRoster();
    else renderClient();
  }
  else if (currentTab === 'cook') renderCook();
  else if (currentTab === 'train') renderTrain();
  else if (currentTab === 'connect') renderConnect();
}

/* ---------------- events ---------------- */

document.querySelectorAll('#tabs button').forEach((button) => {
  button.onclick = () => showTab(button.dataset.tab);
});

$('#incoming-cancel').onclick = () => {
  pending = null;
  $('#incoming').classList.add('hidden');
};

$('#incoming-save').onclick = () => {
  if (!pending) { $('#incoming').classList.add('hidden'); return; }
  const client = pending;
  absorb(client);
  pending = null;
  $('#incoming').classList.add('hidden');
  openClient(client.id);
};

$('#paste-go').onclick = () => {
  const value = $('#paste-link').value;
  if (!value.trim()) return;
  $('#paste-link').value = '';
  consumeAny(value.trim().replace(/^<|>$/g, ''));
};

$('#empty-connect').onclick = () => showTab('connect');

$('#empty-demo').onclick = () => {
  if (clients.some((c) => c.id === 'sample-client')) { showTab('roster'); return; }
  clients.push(sampleClient());
  persist();
  render();
};

/* Remove this client: the client, their days, and the meals planned and
 * sessions booked for them. What goes is counted and worded by
 * client-removal.js, which node can test; this handler only asks and saves.
 * Leaving the meals and sessions behind left them in no week, sendable from
 * nowhere, and in every backup -- see that file. */
$('#client-remove').onclick = () => {
  const client = currentClient();
  if (!client) return;
  const stores = { clients, plans, sessions, roadPicks, sentPlans,
    shoppingItems, shoppingNotes, shoppingTicks };
  const impact = CoachClientRemoval.impact(client.id, stores);
  if (!impact) return;
  if (!confirm(CoachClientRemoval.confirmationPrompt(impact))) return;

  const after = CoachClientRemoval.remove(client.id, stores);
  clients = after.clients;
  plans = after.plans;
  sessions = after.sessions;
  roadPicks = after.roadPicks;
  sentPlans = after.sentPlans;
  shoppingItems = after.shoppingItems;
  shoppingNotes = after.shoppingNotes;
  shoppingTicks = after.shoppingTicks;
  persist();
  saveShopping();
  save(COOK_KEY.plans, plans);
  save(TRAIN_KEY.sessions, sessions);
  save(COOK_KEY.roadPicks, roadPicks);
  save(PLAN_KEY.sentPlans, sentPlans);
  openClientId = null;
  $('#tab-client').disabled = true;
  showTab('roster');
};

const saveSettings = () => save(KEY.settings, settings);

$('#coach-name').oninput = (e) => {
  settings.name = e.target.value;
  saveSettings();
  $('#invite-text').textContent = inviteText();
};

$('#coach-email').oninput = (e) => {
  settings.email = e.target.value;
  saveSettings();
  $('#invite-text').textContent = inviteText();
};

$('#invite-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(inviteText());
    $('#invite-copy').textContent = t('Copied');
    setTimeout(() => { $('#invite-copy').textContent = t('Copy invite'); }, 1500);
  } catch (e) {
    alert(t('Copying was blocked — select the text above and copy it by hand.'));
  }
};

$('#invite-email').onclick = () => {
  const subject = encodeURIComponent(
    t('Sending me your training from LIFT') + (settings.name ? ' — ' + settings.name : ''));
  location.href = `mailto:?subject=${subject}&body=${encodeURIComponent(inviteText())}`;
};

$('#backup-save').onclick = saveBackup;
$('#backup-load').onclick = () => $('#backup-file').click();
$('#backup-file').onchange = (e) => {
  if (e.target.files[0]) loadBackup(e.target.files[0]);
  e.target.value = '';
};

// Charts and the route map are canvases sized from their card's rendered
// width, so they need redrawing when that width changes. Watching the client
// pane rather than the window catches every cause: a rotation, a desktop
// window dragged wider, and a card moving into or out of a two-column grid.
// Only a change in width redraws -- a pane growing taller as it renders must
// not loop back into another render.
let resizeTimer = null;
let clientPaneWidth = 0;
const clientPaneVisible = () =>
  currentTab === 'client' || (currentTab === 'roster' && splitView.matches);
const redrawClient = () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (clientPaneVisible()) renderClient(); }, 150);
};
if ('ResizeObserver' in window) {
  new ResizeObserver((entries) => {
    const width = Math.round(entries[0].contentRect.width);
    if (!width || width === clientPaneWidth) return;
    clientPaneWidth = width;
    redrawClient();
  }).observe($('#client-body'));
} else {
  window.addEventListener('resize', redrawClient);
}

// Crossing 1024px turns two tabs into one view or back again, which changes
// what is on screen, not just its size.
splitView.addEventListener('change', render);

// A link tapped while the app is already open changes the fragment without
// reloading the page.
window.addEventListener('hashchange', () => {
  const hash = location.hash.slice(1);
  if (!hash) return;
  clearFragment();
  consumeAny(hash);
});

/* ---------------- boot ---------------- */

$('#tab-client').disabled = clients.length === 0;
if (clients.length) openClientId = clients[0].id;

const initialHash = location.hash.slice(1);
if (initialHash) {
  clearFragment();
  consumeAny(initialHash);
}


/* ---------------- appearance ---------------- */

/* System / Light / Dark. appearance.js owns the choice and the palette switch;
 * this renders the chips and redraws, because canvas charts are drawn with the
 * palette's colours at draw time and do not change by themselves. */
function renderAppearance() {
  const labels = { system: t('System'), light: t('Light'), dark: t('Dark') };
  chipRow($('#appearance-mode'),
    LiftAppearance.CHOICES.map((v) => ({ label: labels[v], v })),
    (i) => i.v === LiftAppearance.get(),
    (i) => LiftAppearance.set(i.v));
}
LiftAppearance.onChange(() => { renderAppearance(); render(); });
renderAppearance();

/* ---------------- language ----------------
 *
 * System / English / Español, a setting of this browser (i18n.js), so a
 * tester can read Coach in Spanish without changing their browser. Each
 * language is named in itself, so either can be found from the other.
 * Choosing one reloads the page: every screen is drawn in it from the start. */
function renderLanguage() {
  const labels = { system: t('System'), en: 'English', es: 'Español' };
  chipRow($('#language-mode'),
    CoachI18n.CHOICES.map((v) => ({ label: labels[v], v })),
    (i) => i.v === CoachI18n.choice(),
    (i) => { if (i.v !== CoachI18n.choice()) CoachI18n.set(i.v); });
}
renderLanguage();
// The first Spanish load draws English while the table arrives; it is drawn
// again here once it has. Every later load reads the table before app.js runs.
CoachI18n.onChange(() => {
  renderAppearance();
  renderLanguage();
  renderIngredientSources();
  render();
});

/* ---------------- effort ----------------
 *
 * Connect's "Show effort as RIR": a client's logged sets, Booked, the workout
 * cards, the printout and the template editor's field all read through
 * effort.js. Off by default. */
$('#effort-rir').checked = CoachEffort.scale() === CoachEffort.RIR;
$('#effort-rir').onchange = (e) => {
  settings.effort = e.target.checked ? CoachEffort.RIR : CoachEffort.RPE;
  CoachEffort.setScale(settings.effort);
  saveSettings();
};

render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}

/* ---------------- COOK ----------------
 *
 * The trainer half. A coach writes recipes, builds a week for one client, and
 * sends it as a link — the same trip a log makes, in the opposite direction.
 *
 * Recipes and plans live in this browser like everything else here. The plan
 * link carries no recipes of its own beyond what the client needs to cook
 * them, and it rides in the fragment, so dugcanlift.com never sees it.
 *
 * PLAN-FORMAT.md documents the wire shape. The ingredient parser below is the
 * same one in the Android, iOS and web builds of LIFT; all four must agree.
 */

let recipes = load(COOK_KEY.recipes, []);
/* Planned meals across every client, each tagged with the client id it is for.
 * A plan is addressed, not broadcast. */
let plans = load(COOK_KEY.plans, []);

/* Road picks, per client: { clientId: [itemId, ...] }.
 * Ids out of the bundled Road Food file, which LIFT has the same copy of --
 * the spec keeps them stable for exactly this. See road-picks.js. */
let roadPicks = load(COOK_KEY.roadPicks, {});


const LIFT_URL = 'https://www.dugcanlift.com/lift/';

const recipeById = (id) => recipes.find((r) => r.id === id);

const picksFor = (clientId) => CoachRoadPicks.normalise((roadPicks || {})[clientId] || []);

/* Stores one client's picks, dropping the key entirely when there are none:
 * an empty list is how "no picks" is written here and on the wire. */
function setPicksFor(clientId, ids) {
  const list = CoachRoadPicks.normalise(ids);
  if (list.length) roadPicks[clientId] = list;
  else delete roadPicks[clientId];
  save(COOK_KEY.roadPicks, roadPicks);
}

/* The Road Food file, fetched the first time the Road section is opened
 * rather than at launch -- a coach who never marks a pick never pays for it.
 * The same copy LIFT bundles, from dugcanlift-kit; never edited here. */
let roadData = null;
let roadLoading = null;
let roadError = null;

function loadRoadFood() {
  if (roadData) return Promise.resolve(roadData);
  if (!roadLoading) {
    roadLoading = fetch('road-food.json')
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then((raw) => {
        if (!raw || !Array.isArray(raw.chains)) throw new Error('not a Road Food file');
        roadData = {
          chains: raw.chains.filter(Boolean),
          snacks: Array.isArray(raw.snacks) ? raw.snacks.filter(Boolean) : [],
        };
        roadError = null;
        return roadData;
      })
      .catch((e) => {
        // Cleared so opening the section again tries again, once there is signal.
        roadError = e;
        roadLoading = null;
        throw e;
      });
  }
  return roadLoading;
}

/* ---------------- plan link ---------------- */

/* The envelope -- deflate-raw and base64url, or 'u' for uncompressed where
 * the browser has no CompressionStream -- lives in prescriptions.js as
 * `pack`, beside the workout encoding, so node can run the whole encoder. */

/* Builds the link for one client's week.
 *
 * Recipes ride inline, but only the ones this plan actually uses, and only the
 * fields needed to cook and log them. That is what keeps a month of dinners
 * inside a link an email client will not mangle.
 */
async function encodePlan(clientId) {
  const payload = planPayload(clientId);
  if (!payload) return null;
  // 'u' is the uncompressed fallback the decoder already understands, for
  // browsers without CompressionStream.
  const body = await CoachPrescriptions.pack(JSON.stringify(payload));
  return `${LIFT_URL}#1${body}`;
}

/* The same link, recorded as it goes.
 *
 * Every way of sending a plan goes through here, and `encodePlan` alone stays
 * side-effect-free -- the size note under the buttons re-encodes on every
 * render, and recording from there would file a plan nobody sent.
 *
 * Recorded when the coach asks for the link, not when a client receives one:
 * the clipboard and a mail app are both past where this page can see, and no
 * platform sees into either. A plan a coach copied and did not send may be
 * recorded, which is the accepted cost; the card says so in its own words and
 * never claims the link arrived. An abandoned copy is re-copied identically a
 * moment later, and the hash reads that as one plan rather than two. */
async function sendPlan(clientId) {
  const payload = planPayload(clientId);
  if (!payload) return null;
  const body = await CoachPrescriptions.pack(JSON.stringify(payload));
  await recordSentPlan(clientId, payload);
  return `${LIFT_URL}#1${body}`;
}

async function recordSentPlan(clientId, payload) {
  try {
    sentPlans = CoachPlanLog.record(sentPlans, {
      id: newId(),
      clientId,
      sentAt: Math.floor(Date.now() / 1000),
      payloadHash: await CoachPlanLog.hash(payload),
      payload,
    });
    save(PLAN_KEY.sentPlans, sentPlans);
  } catch (e) {
    // A record that cannot be written must never stop a plan being sent.
    console.warn('could not record the sent plan', e);
  }
}

function planPayload(clientId) {
  const client = clients.find((c) => c.id === clientId);
  const mine = plans.filter((p) => p.clientId === clientId);
  const myTraining = sessions.filter((k) => k.clientId === clientId);
  // Road picks ride in the same link, and are a send of their own: a coach
  // whose only answer this week is "these are fine on the road" has something
  // to send. Meals and training stay independent of each other as before.
  const picks = CoachRoadPicks.wire(picksFor(clientId));
  if (!client || (!mine.length && !myTraining.length && !picks)) return null;

  const used = [...new Set(mine.map((m) => m.recipeId))];
  const index = {};
  const inline = [];
  used.forEach((id) => {
    const r = recipeById(id);
    if (!r) return;
    index[id] = inline.length;
    // `u` per serving, omitted when no macro was entered -- a zero would
    // become a zero-calorie dinner in the client's day total -- and `ux`
    // when any of saturated fat, sugar and sodium is known.
    inline.push(CoachRecipeNutrition.planRecipe(r, CoachNutrients.row));
  });

  // Workout templates ride inline the same way recipes do, and for the same
  // reason: only the ones this plan actually schedules.
  const usedWorkouts = [...new Set(myTraining.map((k) => k.workoutId))];
  const workoutIndex = {};
  const inlineWorkouts = [];
  usedWorkouts.forEach((id) => {
    const w = workoutById(id);
    if (!w) return;
    workoutIndex[id] = inlineWorkouts.length;
    // Sides ride as `b: 1` on an each-side exercise and a sixth tuple
    // position on a set that names one; both are absent otherwise, so a plan
    // with neither is the same bytes it always was. See prescriptions.js.
    inlineWorkouts.push(CoachPrescriptions.workoutWire(w));
  });

  const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  const payload = {
    v: 1,
    t: 'plan',
    l: client.id,
    n: settings.name || '',
    r: inline,
    m: mine
      .filter((p) => index[p.recipeId] !== undefined)
      .map((p) => ({ d: p.date, s: MEALS.indexOf(p.meal), x: index[p.recipeId], q: p.servings })),
  };

  if (inlineWorkouts.length) {
    payload.w = inlineWorkouts;
    payload.k = myTraining
      .filter((k) => workoutIndex[k.workoutId] !== undefined)
      .map((k) => ({ d: k.date, x: workoutIndex[k.workoutId] }));
  }

  // `rf` is a flat list of Road Food item ids, left out entirely when there
  // are none. Nothing is dropped here for being absent from this app's copy
  // of the file: the client's build is the only one that can say what it has,
  // and it skips an id it does not know. See PLAN-FORMAT.md "Road picks".
  if (picks) payload.rf = picks;

  return payload;
}

/* Builds a link carrying a recipe or a workout on its own, with nothing
 * booked into a day.
 *
 * Same envelope and same addressing as a week — the only difference is the
 * absence of `m` and `k`, which the receiving app reads as "file this, don't
 * schedule it". */
async function encodeLibrary(clientId, { recipeIds = [], workoutIds = [] }) {
  const client = clients.find((c) => c.id === clientId);
  if (!client || (!recipeIds.length && !workoutIds.length)) return null;

  const payload = {
    v: 1,
    t: 'plan',
    l: client.id,
    n: settings.name || '',
  };

  const inlineRecipes = recipeIds.map(recipeById).filter(Boolean)
    .map((r) => CoachRecipeNutrition.planRecipe(r, CoachNutrients.row));
  if (inlineRecipes.length) payload.r = inlineRecipes;

  const inlineWorkouts = workoutIds.map(workoutById).filter(Boolean)
    .map(CoachPrescriptions.workoutWire);
  if (inlineWorkouts.length) payload.w = inlineWorkouts;

  const body = await CoachPrescriptions.pack(JSON.stringify(payload));
  return `${LIFT_URL}#1${body}`;
}

/* The send panel and the two pickers open inside the page, below or away from
 * the button that opened them. Focus goes to the panel's title so a keyboard
 * or screen reader lands where the page just changed, and back to that button
 * on Cancel. After a pick the button has usually been redrawn, so there is
 * nothing to return to and focus stays where the page puts it. */
const panelOpener = new Map();

function openPanel(panel, title) {
  const from = document.activeElement;
  if (!panelOpener.has(panel)) panelOpener.set(panel, from && from !== document.body ? from : null);
  panel.classList.remove('hidden');
  panel.scrollIntoView({ block: 'nearest' });
  title.focus({ preventScroll: true });
}

function closePanel(panel) {
  panel.classList.add('hidden');
  const back = panelOpener.get(panel);
  panelOpener.delete(panel);
  if (back && back.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
}

/* One panel for "send just this", used by both recipes and workouts. A coach
 * with several clients has to say who it is for; a plan is addressed. */
function openSendPanel(title, describe, build) {
  const panel = $('#send-one');
  $('#send-one-title').textContent = title;
  $('#send-one-what').textContent = describe;

  const select = $('#send-one-client');
  select.innerHTML = '';
  clients.forEach((client) => {
    const option = document.createElement('option');
    option.value = client.id;
    option.textContent = client.name;
    select.appendChild(option);
  });

  const note = $('#send-one-note');
  if (!clients.length) {
    note.textContent = t('No clients yet. A plan is addressed to one person, so add a client first.');
    $('#send-one-copy').disabled = true;
    $('#send-one-mail').disabled = true;
  } else {
    note.textContent = '';
    $('#send-one-copy').disabled = false;
    $('#send-one-mail').disabled = false;
  }

  $('#send-one-copy').onclick = async () => {
    const link = await build(select.value);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      $('#send-one-copy').textContent = t('Copied');
      setTimeout(() => { $('#send-one-copy').textContent = t('Copy link'); }, 1500);
    } catch (e) {
      alert(t('Copying was blocked by the browser.'));
    }
  };

  $('#send-one-mail').onclick = async () => {
    const link = await build(select.value);
    if (!link) return;
    const client = clients.find((c) => c.id === select.value);
    const who = settings.name || t('your coach');
    const subject = encodeURIComponent(t('{title} from {who}', { title, who }));
    const body = encodeURIComponent(t('{greeting},\n\n{what}. Open this on your phone '
      + 'and LIFT will keep it for you.\n\n{link}\n\n'
      + 'Nothing in that link goes to a server.\n\n{who}\n', {
      greeting: client ? client.name : t('Hi'), what: describe, link, who,
    }));
    location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  openPanel(panel, $('#send-one-title'));
}

$('#send-one-cancel').onclick = () => closePanel($('#send-one'));

/* ---------------- COOK views ---------------- */

let cookSection = 'recipes';
let editingRecipeId = null;
// What a recipe link filled the open form from: the page's source fields and
// its own nutrition, which Save adds to the new recipe. Null for every other
// way the form opens. See "Recipe links" below.
let recipeImport = null;
let planClientId = null;

/* A recipe's weight unit is the coach's display preference: grams or ounces,
 * never a volume, because a cup of oil and a cup of flour are not the same
 * mass. Kept apart from `settings.unit`, which is for a client's bodyweight.
 * The model is always grams. Same factor as LIFT web's food-amount.js and
 * ServingUnit in the iOS and Android builds. */
const RECIPE_WEIGHT_UNITS = {
  grams: { key: 'grams', label: 'Grams', abbreviation: 'g',
           toGrams: (v) => v, fromGrams: (g) => g },
  ounces: { key: 'ounces', label: 'Ounces', abbreviation: 'oz',
            toGrams: (v) => v * 28.3495, fromGrams: (g) => g / 28.3495 },
};
const recipeWeightUnit = () => RECIPE_WEIGHT_UNITS[settings.recipeWeightUnit] || RECIPE_WEIGHT_UNITS.grams;
const roundOne = (v) => Math.round(v * 10) / 10;

/* The typed weight in grams, or null when blank or not a positive number. Null
 * is a real answer: an unweighed recipe keeps planning by servings. */
function recipeWeightGrams() {
  const typed = parseFloat($('#r-weight').value);
  if (!isFinite(typed) || typed <= 0) return null;
  return recipeWeightUnit().toGrams(typed);
}

/* Unit chips. Switching carries the weight across through grams rather than
 * relabelling the number, so 1200 g becomes 42.3 oz and never 1200 oz. */
function renderRecipeWeightUnit() {
  chipRow($('#r-weight-mode'),
    Object.values(RECIPE_WEIGHT_UNITS).map((u) => ({ ...u, label: t(u.label) })),
    (u) => u.key === recipeWeightUnit().key,
    (u) => {
      const before = recipeWeightGrams();
      settings.recipeWeightUnit = u.key;
      save(KEY.settings, settings);
      if (before) $('#r-weight').value = roundOne(recipeWeightUnit().fromGrams(before));
      renderRecipeWeightUnit();
    });
  $('#r-weight-label').textContent = t('Total weight ({unit})', { unit: recipeWeightUnit().abbreviation });
  renderRecipeWeightEach();
}

/* "4 servings · 300 g each", when both numbers are known. */
function renderRecipeWeightEach() {
  const grams = recipeWeightGrams();
  const count = parseFloat($('#r-servings').value);
  const out = $('#r-weight-each');
  if (!grams || !(count > 0)) { out.textContent = ''; return; }
  const unit = recipeWeightUnit();
  out.textContent = tn(count, '{n} serving · {each} each', '{n} servings · {each} each',
    { each: `${roundOne(unit.fromGrams(grams / count))} ${unit.abbreviation}` });
}

function renderCook() {
  chipRow($('#cook-sections'),
    [{ label: t('Recipes'), v: 'recipes' }, { label: t('Plan'), v: 'plan' },
     { label: t('Shopping'), v: 'shopping' }, { label: t('Road'), v: 'road' },
     { label: t('Dough'), v: 'dough' }],
    (i) => i.v === cookSection,
    (i) => {
      setCookSection(i.v);
      $('#recipe-form').classList.add('hidden');
      recipeImport = null;
      renderCook();
    });

  $('#cook-recipes').classList.toggle('hidden', cookSection !== 'recipes');
  $('#cook-plan').classList.toggle('hidden', cookSection !== 'plan');
  $('#cook-shopping').classList.toggle('hidden', cookSection !== 'shopping');
  $('#cook-road').classList.toggle('hidden', cookSection !== 'road');
  $('#cook-dough').classList.toggle('hidden', cookSection !== 'dough');

  if (cookSection === 'recipes') renderCookRecipes();
  if (cookSection === 'plan') renderCookPlan();
  if (cookSection === 'shopping') renderCookShopping();
  if (cookSection === 'road') renderCookRoad();
  if (cookSection === 'dough') renderCookDough();
}

/* The recipe search is a filter for the moment, not a setting: nothing is
 * stored, and moving to another section clears it. */
function setCookSection(v) {
  if (v !== cookSection) {
    $('#recipe-search').value = '';
    recipeTagChip = null;
    // A move or a review belongs to the plan it was opened on.
    $('#move-panel').classList.add('hidden');
    closeFill();
  }
  cookSection = v;
}

/* The tag chip the recipe list is filtered by: null is All. A filter for the
 * moment like the search, never stored, and cleared with it. */
let recipeTagChip = null;

/* A recipe's tags as stored, read leniently (recipe-tags.js). */
const recipeTags = (r) => CoachRecipeTags.of(r);

/* A chip is a button whose selected state is drawn in colour. Colour is not
 * a state to a screen reader, so it says so -- `aria-pressed`, the spelling
 * the per-side picker and the each-side toggle in this file already use. */
function chipRow(container, items, isOn, onPick) {
  container.innerHTML = '';
  items.forEach((item) => {
    const b = document.createElement('button');
    const on = isOn(item);
    b.className = 'chip' + (on ? ' on' : '');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = item.label;
    b.onclick = () => onPick(item);
    container.appendChild(b);
  });
}

function cookEl(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function renderCookRecipes() {
  const list = $('#recipe-list');
  list.innerHTML = '';
  $('#recipe-search-wrap').classList.toggle('hidden', !recipes.length);
  $('#recipe-add-all-wrap').classList.add('hidden');

  if (!recipes.length) {
    list.appendChild(cookEl('p', 'muted',
      t('No recipes yet. Write the ones you actually give clients — the plan and '
      + 'their shopping list build themselves from here.')));
    return;
  }

  // Tags: All, then one chip per tag in use, most used first (the kit's
  // RecipeTags rules). A chip whose last recipe went falls back to All. The
  // list shows a recipe when it matches the search AND the chip.
  const chips = CoachRecipeTags.chips(recipes);
  recipeTagChip = LiftRecipeTags.selection(recipeTagChip, chips);
  $('#recipe-tags').classList.toggle('hidden', !chips.length);
  chipRow($('#recipe-tags'),
    [{ label: t('All'), v: null }].concat(chips.map((tag) => ({ label: tag, v: tag }))),
    (i) => i.v === recipeTagChip,
    (i) => { recipeTagChip = i.v; renderCookRecipes(); });

  const query = $('#recipe-search').value;
  const shown = CoachRecipeTags.shown(recipes, recipeTagChip,
    (r) => CoachDough.recipeMatches(r, query))
    .sort((a, b) => a.name.localeCompare(b.name));

  // A tag is a collection: with a tag chip selected, the recipes shown (the
  // chip and the search both apply) can go onto one client's list at once.
  $('#recipe-add-all-wrap').classList.toggle('hidden', recipeTagChip == null);
  const addAll = CoachAddAll.availability(clients);
  $('#recipe-add-all').disabled = !addAll.enabled || !shown.length;
  $('#recipe-add-all-note').textContent = addAll.line || '';
  $('#recipe-add-all-note').classList.toggle('hidden', !addAll.line);
  $('#recipe-add-all').onclick = () => openAddAll(recipeTagChip, shown, $('#recipe-add-all'));

  if (!shown.length) {
    list.appendChild(cookEl('p', 'muted', t('No recipe matches "{query}".', { query: query.trim() })));
    return;
  }

  shown.forEach((r) => {
    const card = cookEl('div', 'card');
    card.appendChild(cookEl('strong', null, r.name));
    card.appendChild(cookEl('p', 'muted', servingsText(r.servings)));
    const tags = recipeTags(r);
    if (tags.length) card.appendChild(cookEl('p', 'muted recipetags', tags.join(' · ')));

    const n = r.nutritionPerServing;
    // " · estimated" after the macros when they are an estimate, as Coach
    // iPhone's card has it.
    card.appendChild(cookEl('p', 'muted', CoachRecipeNutrition.cardMacroLine(n, trimNum)));
    const detail = CoachNutrients.foodLine(n);
    if (detail) card.appendChild(cookEl('p', 'muted', t('{detail} a serving', { detail })));

    if ((r.ingredients || []).length) {
      card.appendChild(cookEl('p', 'muted',
        tn(r.ingredients.length, '{n} ingredient', '{n} ingredients')));
    }

    // Cook mode: the recipe one step at a time, the screen held on.
    const cook = cookEl('button', 'chip', t('Cook'));
    cook.setAttribute('aria-label', t('Cook {name}', { name: r.name }));
    cook.onclick = (event) => {
      event.stopPropagation();
      openCookMode(r.id);
    };
    card.appendChild(cook);

    // A click anywhere on the card still opens it; Edit is the same thing as
    // a real button, so a keyboard or switch can reach the form (and Delete,
    // which lives in it). The same pair the workout cards carry.
    const edit = cookEl('button', 'chip', t('Edit'));
    edit.setAttribute('aria-label', t('Edit {name}', { name: r.name }));
    edit.onclick = (event) => {
      event.stopPropagation();
      openRecipeForm(r.id);
    };
    card.appendChild(edit);

    // A variation: a copy saved at once and opened in the editor.
    const dup = cookEl('button', 'chip', t('Duplicate'));
    dup.setAttribute('aria-label', t('Duplicate {name}', { name: r.name }));
    dup.onclick = (event) => {
      event.stopPropagation();
      duplicateRecipe(r.id);
    };
    card.appendChild(dup);

    const send = cookEl('button', 'chip', t('Send'));
    send.onclick = (event) => {
      event.stopPropagation();
      openSendPanel(r.name, t('The recipe "{name}"', { name: r.name }),
        (clientId) => encodeLibrary(clientId, { recipeIds: [r.id] }));
    };
    card.appendChild(send);

    // The recipe as plain text: the share sheet, or paper. Neither is a send
    // and neither records anything.
    const share = cookEl('button', 'chip', t('Share'));
    share.setAttribute('aria-label', t('Share {name}', { name: r.name }));
    share.onclick = (event) => {
      event.stopPropagation();
      shareText(CoachDough.storedRecipeText(r), share);
    };
    card.appendChild(share);

    const print = cookEl('button', 'chip', t('Print'));
    print.setAttribute('aria-label', t('Print {name}', { name: r.name }));
    print.onclick = (event) => {
      event.stopPropagation();
      printText(r.name, CoachDough.storedRecipeText(r));
    };
    card.appendChild(print);

    // The recipe's ingredients onto a client's shopping list. A list is one
    // client's, so with no clients there is nowhere to put them.
    const toList = cookEl('button', 'chip', t('Add ingredients to the list'));
    toList.setAttribute('aria-label', t('Add ingredients of {name} to the list', { name: r.name }));
    toList.disabled = !clients.length || !(r.ingredients || []).length;
    toList.onclick = (event) => {
      event.stopPropagation();
      openAddIngredients(r, toList);
    };
    card.appendChild(toList);
    if (!clients.length) card.appendChild(cookEl('p', 'muted small', t('Add a client first.')));

    card.onclick = () => openRecipeForm(r.id);
    list.appendChild(card);
  });
}

$('#recipe-search').oninput = () => renderCookRecipes();

/* Plain text out through the system share sheet, or onto the clipboard where
 * a browser has no share sheet, saying "Copied" on the button that asked.
 * Cancelling the sheet is not a failure and copies nothing. */
async function shareText(text, button) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    const label = button.textContent;
    button.textContent = t('Copied');
    setTimeout(() => { button.textContent = label; }, 1500);
  } catch (e) {
    alert(t('Copying was blocked by the browser.'));
  }
}

/* ---------------- COOK: Cook mode ----------------
 *
 * One step per screen in large type, "Step 3 of 8", Back and Next (and the
 * arrow keys), and Ingredients with a servings stepper. The paging, the
 * scaling and the words are the kit's (cook/cook-mode.js, LiftCookMode), the
 * same in all six Cook builds: blank steps dropped, Next stops at the last
 * step, servings step by 1 from the recipe's own with a floor of 1, a parsed
 * line scales and an unparsed one reads as written, and a number inside a
 * step never scales. The screen is held on while it is open and let go on
 * close and when the page is hidden (screen-hold.js). Nothing is stored:
 * closing forgets the step and the servings. */
const cookScreen = CoachScreenHold.create(navigator, document);
let cooking = null;   // { recipeId, state, opener }

function openCookMode(recipeId) {
  const r = recipeById(recipeId);
  if (!r) return;
  const from = document.activeElement;
  cooking = {
    recipeId,
    state: LiftCookMode.create(r.steps || [], r.servings),
    opener: from && from !== document.body ? from : null,
  };
  $('#cm-title').textContent = r.name;
  $('#cm-ingredients').classList.add('hidden');
  $('#cm-show-ingredients').setAttribute('aria-expanded', 'false');
  $('#cook-mode').classList.remove('hidden');
  document.body.classList.add('cooking');
  renderCookMode();
  cookScreen.hold();
  $('#cm-title').focus({ preventScroll: true });
}

function closeCookMode() {
  if (!cooking) return;
  const back = cooking.opener;
  cooking = null;
  cookScreen.release();
  $('#cook-mode').classList.add('hidden');
  document.body.classList.remove('cooking');
  if (back && back.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
}

/* A rule from cook-mode.js, applied to the open recipe's state. */
function cookModeDo(fn, ...args) {
  if (!cooking) return;
  const next = fn(cooking.state, ...args);
  if (next && typeof next === 'object') cooking.state = next;
  renderCookMode();
}

function renderCookMode() {
  if (!cooking) return;
  const r = recipeById(cooking.recipeId);
  const state = cooking.state;
  const has = LiftCookMode.hasSteps(state);
  $('#cm-empty').classList.toggle('hidden', has);
  $('#cm-step').classList.toggle('hidden', !has);
  $('#cm-label').classList.toggle('hidden', !has);
  $('#cm-back').classList.toggle('hidden', !has);
  $('#cm-next').classList.toggle('hidden', !has);
  if (has) {
    // The kit's "Step 3 of 8" (cook/cook-mode.js, pinned, so English); in
    // another language the same two numbers in the table's words.
    $('#cm-label').textContent = CoachI18n.language() === 'en' ? LiftCookMode.stepLabel(state)
      : t('Step {n} of {total}', { n: state.index + 1, total: state.steps.length });
    $('#cm-step').textContent = LiftCookMode.step(state);
    $('#cm-back').disabled = !LiftCookMode.canGoBack(state);
    $('#cm-next').disabled = !LiftCookMode.canGoNext(state);
  }
  $('#cm-servings').textContent = servingsText(state.servings);
  $('#cm-fewer').disabled = state.servings <= 1;
  const list = $('#cm-ingredient-list');
  list.innerHTML = '';
  LiftCookMode.ingredientLines(state, (r && r.ingredients) || [])
    .forEach((line) => list.appendChild(cookEl('li', null, line)));
}

$('#cm-close').onclick = closeCookMode;
$('#cm-back').onclick = () => cookModeDo(LiftCookMode.back);
$('#cm-next').onclick = () => cookModeDo(LiftCookMode.next);
$('#cm-fewer').onclick = () => cookModeDo(LiftCookMode.stepServings, -1);
$('#cm-more').onclick = () => cookModeDo(LiftCookMode.stepServings, 1);
$('#cm-show-ingredients').onclick = () => {
  const panel = $('#cm-ingredients');
  const open = panel.classList.toggle('hidden') === false;
  $('#cm-show-ingredients').setAttribute('aria-expanded', String(open));
};
// No steps: Edit closes Cook mode and opens the recipe in the editor.
$('#cm-edit').onclick = () => {
  const id = cooking && cooking.recipeId;
  closeCookMode();
  if (id) openRecipeForm(id);
};

// The arrow keys page, Escape closes. Only while Cook mode is open, and never
// while a field has the keyboard.
document.addEventListener('keydown', (event) => {
  if (!cooking || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Escape') { event.preventDefault(); closeCookMode(); return; }
  if (event.key === 'ArrowRight') { event.preventDefault(); cookModeDo(LiftCookMode.next); }
  if (event.key === 'ArrowLeft') { event.preventDefault(); cookModeDo(LiftCookMode.back); }
});

// A swipe on a touch screen pages too: sideways, at least 60 px, and more
// sideways than down, so scrolling a long step never turns the page.
(() => {
  let start = null;
  const body = $('#cm-body');
  body.addEventListener('pointerdown', (e) => {
    start = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY };
  });
  body.addEventListener('pointerup', (e) => {
    if (!start || !cooking) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    cookModeDo(dx < 0 ? LiftCookMode.next : LiftCookMode.back);
  });
  body.addEventListener('pointercancel', () => { start = null; });
})();

/* The tags on the recipe in the editor, as the coach is changing them. Saved
 * only with the recipe. */
let tagsDraft = [];

function renderFormTags() {
  const box = $('#r-tags');
  box.innerHTML = '';
  tagsDraft.forEach((tag) => {
    const chip = cookEl('button', 'chip');
    chip.type = 'button';
    chip.appendChild(cookEl('span', null, tag));
    chip.appendChild(cookEl('span', null, '\u00d7'));
    chip.lastChild.setAttribute('aria-hidden', 'true');
    chip.setAttribute('aria-label', t('Remove {name}', { name: tag }));
    chip.onclick = () => {
      tagsDraft = tagsDraft.filter((other) => other !== tag);
      renderFormTags();
    };
    box.appendChild(chip);
  });
  box.classList.toggle('hidden', !tagsDraft.length);
  renderTagSuggestions();
}

// The tags already in use, minus those on this recipe, that contain what has
// been typed: a coach's "Dinner" stays "Dinner" rather than gaining "dinner".
function renderTagSuggestions() {
  const list = $('#r-tag-suggestions');
  list.innerHTML = '';
  const chips = CoachRecipeTags.chips(recipes);
  LiftRecipeTags.suggestions($('#r-tag-input').value, tagsDraft, chips).forEach((tag) => {
    const o = document.createElement('option');
    o.value = tag;
    list.appendChild(o);
  });
}

// The field stops at 40 characters (maxlength); the rule itself never cuts,
// so a longer tag arriving in a backup is kept as written.
function addTypedTag() {
  const field = $('#r-tag-input');
  const before = tagsDraft.length;
  tagsDraft = LiftRecipeTags.normalize(tagsDraft.concat([field.value]));
  field.value = '';
  renderFormTags();
  return tagsDraft.length !== before;
}

$('#r-tag-add').onclick = () => {
  addTypedTag();
  $('#r-tag-input').focus();
};
$('#r-tag-input').onkeydown = (event) => {
  if (event.key === 'Enter') { event.preventDefault(); addTypedTag(); }
};
$('#r-tag-input').oninput = renderTagSuggestions;
$('#r-tag-input').maxLength = LiftRecipeTags.EDITOR_MAX_LENGTH;

const RECIPE_DETAIL_INPUTS = { saturatedFatG: '#r-sat', sugarG: '#r-sugar', sodiumMg: '#r-sodium' };

/* A stored macro shown in the form as the recipe cards show it (trimNum, two
 * places), so a catalogue recipe divided by 6 reads 149.68 rather than
 * 149.68333333333334. The stored figure is kept beside it, and Save writes it
 * back unchanged unless the field was edited: reopening a recipe to rename it
 * must not round the numbers it was saved with. LIFT web's rule, word for
 * word (dugcanlift-site lift/app.js). */
function showStoredMacro(selector, value) {
  const field = $(selector);
  const known = Number.isFinite(value);
  field.value = known ? trimNum(value) : '';
  field.dataset.stored = known ? String(value) : '';
  field.dataset.shown = field.value;
}

function openRecipeForm(id) {
  editingRecipeId = id;
  recipeImport = null;
  const r = id ? recipeById(id) : null;
  tagsDraft = recipeTags(r);
  $('#r-tag-input').value = '';
  renderFormTags();
  $('#r-name').value = r ? r.name : '';
  $('#r-servings').value = r ? r.servings : 4;
  // Grams on the recipe, the coach's preferred unit on screen.
  $('#r-weight').value = r && r.totalWeightGrams > 0
    ? roundOne(recipeWeightUnit().fromGrams(r.totalWeightGrams))
    : '';
  renderRecipeWeightUnit();
  $('#r-ingredients').value = r ? (r.ingredients || []).map((i) => i.rawText).join('\n') : '';
  $('#r-steps').value = r ? (r.steps || []).join('\n') : '';
  const n = r && r.nutritionPerServing;
  // Five zeros are placeholders on a recipe that holds only saturated fat,
  // sugar or sodium, and reopen blank rather than as a zero-calorie dish.
  const macros = CoachRecipeNutrition.hasMacros(n);
  showStoredMacro('#r-cal', macros ? n.calories : null);
  showStoredMacro('#r-p', macros ? n.proteinG : null);
  showStoredMacro('#r-c', macros ? n.carbsG : null);
  showStoredMacro('#r-f', macros ? n.fatG : null);
  // Fiber is often unknown on a recipe that has the other four, and unknown
  // reopens blank rather than as a zero nobody measured. A stored 0 is a
  // figure and reopens as 0 (recipe-nutrition.js storedFiber).
  const fiber = CoachRecipeNutrition.storedFiber(n);
  showStoredMacro('#r-fib', fiber);
  $('#r-delete').classList.toggle('hidden', !r);

  // A recipe already carrying macros counts as typed: reopening it to add one
  // more ingredient must not throw away numbers that were already right.
  ['#r-cal', '#r-p', '#r-c', '#r-f'].forEach((selector) => {
    $(selector).dataset.typed = macros ? '1' : '';
  });
  // Fiber counts as typed only when the recipe states it, 0 included. A
  // recipe without it leaves the field open to the ingredient tally rather
  // than pinning it to a blank nobody chose.
  $('#r-fib').dataset.typed = fiber == null ? '' : '1';
  // Saturated fat, sugar and sodium the same way, one at a time: a known
  // value is kept, an unknown one stays open to the tally.
  const known = CoachNutrients.details(n);
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([key, selector]) => {
    $(selector).value = known[key] == null ? '' : known[key];
    $(selector).dataset.typed = known[key] == null ? '' : '1';
  });
  renderRecipeEstimated(r);
  ingredientTally = null;
  $('#ing-query').value = '';
  $('#ing-results').innerHTML = '';
  $('#ing-tally').textContent = '';

  showRecipeForm();
}

/* Coach iPhone's line under the macros of a recipe whose macros are an
 * estimate, with the source's own note under it. Hidden for every other
 * recipe, and for a new one. The flag rides on the stored recipe and Save
 * carries it, so the line describes the recipe as it was opened. */
function renderRecipeEstimated(r) {
  const box = $('#r-estimated');
  const shown = CoachRecipeNutrition.estimatedNote(r);
  box.classList.toggle('hidden', !shown);
  $('#r-estimated-note').textContent = shown ? shown.note : '';
  $('#r-estimated-source').textContent = shown && shown.source ? shown.source : '';
  $('#r-estimated-source').classList.toggle('hidden', !(shown && shown.source));
}

/* Unhides the editor and brings it on screen. Every way in needs both: the
 * form sits below the recipe list at every width, so a form that is only
 * unhidden -- or only filled -- can be a full list's height out of sight. */
function showRecipeForm() {
  const form = $('#recipe-form');
  form.classList.remove('hidden');
  form.scrollIntoView({ block: 'start' });
  $('#r-name').focus({ preventScroll: true });
}

$('#recipe-new').onclick = () => openRecipeForm(null);
$('#r-cancel').onclick = () => {
  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  recipeImport = null;
};

$('#r-delete').onclick = () => {
  if (!editingRecipeId) return;
  recipes = recipes.filter((r) => r.id !== editingRecipeId);
  plans = plans.filter((p) => p.recipeId !== editingRecipeId);
  save(COOK_KEY.recipes, recipes);
  save(COOK_KEY.plans, plans);
  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  renderCook();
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
  // Null unless something was typed. An untouched form must not write zeros.
  //
  // Fibre used to be hard-coded to 0 here because there was no field for it,
  // so a recipe that arrived carrying fibre lost it the first time anyone
  // opened it and pressed Save. Sugar and sodium went the same way until the
  // merge moved to recipe-nutrition.js, which carries every key the form
  // does not show.
  // A recipe link's page nutrition stands in for a new recipe's existing
  // figures, so its `estimated` mark is carried the way any key the form does
  // not show is; the fields themselves are whatever the form now says.
  const existing = editingRecipeId
    ? (recipes.find((r) => r.id === editingRecipeId) || {}).nutritionPerServing
    : (recipeImport ? recipeImport.nutrition : null);
  // Saturated fat, sugar and sodium are form fields; blank removes them.
  const details = {};
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([key, selector]) => {
    details[key] = CoachNutrients.parseField($(selector).value);
  });
  const nutrition = CoachRecipeNutrition.mergeNutrition(typed, existing, details);

  const lines = (sel) => $(sel).value.split('\n').map((l) => l.trim()).filter(Boolean);
  const servings = parseFloat($('#r-servings').value) || 1;

  const body = {
    name,
    servings: servings > 0 ? servings : 1,
    ingredients: lines('#r-ingredients').map(parseIngredient),
    steps: lines('#r-steps'),
    nutritionPerServing: nutrition,
    // Written even when null, so clearing the field on an existing recipe
    // clears it -- the spread over the old recipe would otherwise keep it.
    totalWeightGrams: recipeWeightGrams(),
  };

  // Tags ride on the recipe, and only when it has some: an untagged recipe
  // carries no key at all, so its stored and backed-up shape is what it was
  // before tags. A tag typed but not yet added is added by Save.
  const tags = tagsDraft.concat([$('#r-tag-input').value]);
  const withTags = (r) => CoachRecipeTags.withTags(r, tags);

  if (editingRecipeId) {
    recipes = recipes.map((r) => (r.id === editingRecipeId ? withTags({ ...r, ...body }) : r));
    save(COOK_KEY.recipes, recipes);
  } else if (recipeImport) {
    // The page address is the recipe's source, as a Safari share's is on the
    // iPhone. Never fetched, here or anywhere.
    addLibraryRecipe(withTags({ ...body, ...recipeImport.source, importedAt: Date.now() }));
  } else {
    addLibraryRecipe(withTags(body));
  }

  $('#recipe-form').classList.add('hidden');
  editingRecipeId = null;
  recipeImport = null;
  renderCook();
};

/* A new recipe in the library. The form's Save and the catalogue's Add both
 * come through here, so a copied recipe is an ordinary one from then on. */
function addLibraryRecipe(body) {
  const recipe = { id: cookUid(), ...body };
  recipes.push(recipe);
  save(COOK_KEY.recipes, recipes);
  return recipe;
}

/* Duplicate on a recipe card: a new recipe with the kit's copy name and
 * everything else the original stores (duplicate.js), saved at once and
 * opened in the editor, as New recipe is. Cancel there keeps the copy; Delete
 * removes it. Planned meals, shopping lines and sent plans name the original
 * by id and stay with it. */
function duplicateRecipe(id) {
  const original = recipeById(id);
  if (!original) return;
  const copy = CoachDuplicate.recipe(original, recipes, cookUid, Date.now());
  recipes.push(copy);
  save(COOK_KEY.recipes, recipes);
  renderCookRecipes();
  openRecipeForm(copy.id);
}

/* ---------------- COOK: Dough ----------------
 *
 * A calculator over dough.js. Its state is in memory only, starting from
 * Neapolitan's defaults each time the page loads, and nothing reaches the
 * library until Save as recipe. The piece weight is held in grams and shown in
 * the coach's recipe weight unit, the same preference the recipe editor's
 * weight uses, so switching the unit converts and never relabels. */
let dough = CoachDough.defaultInput();

const doughUnit = () => recipeWeightUnit().abbreviation;
const DOUGH_PERCENT_FIELD = (key) => `#dough-p-${key}`;

function fillSelect(select, items, value) {
  if (!select.options.length) {
    items.forEach((item) => {
      const o = document.createElement('option');
      o.value = item.id;
      o.textContent = t(item.name);
      select.appendChild(o);
    });
  }
  select.value = value;
}

/* Every control from the state. Called when the section opens and after a
 * pick that changes more than one field, never while a field is being typed
 * in, so a half-typed number is not rewritten under the cursor. */
function renderCookDough() {
  const style = CoachDough.style(dough.style);
  fillSelect($('#dough-style'), CoachDough.STYLES, dough.style);
  fillSelect($('#dough-yeast'), CoachDough.YEAST_TYPES, dough.yeastType);
  fillSelect($('#dough-ferment'), CoachDough.FERMENTATIONS, dough.fermentation);
  $('#dough-pieces').value = dough.pieces;

  chipRow($('#dough-unit'),
    Object.values(RECIPE_WEIGHT_UNITS).map((u) => ({ ...u, label: t(u.label) })),
    (u) => u.key === recipeWeightUnit().key,
    (u) => {
      settings.recipeWeightUnit = u.key;
      save(KEY.settings, settings);
      renderCookDough();
    });
  $('#dough-weight-label').textContent = t('Piece weight ({unit})', { unit: doughUnit() });
  $('#dough-weight').value = CoachDough.roundText(
    doughUnit() === 'oz' ? CoachDough.ouncesFromGrams(dough.pieceGrams) : dough.pieceGrams, 2);

  const percents = CoachDough.effectivePercents(dough);
  CoachDough.PERCENT_KEYS.forEach((key) => {
    $(DOUGH_PERCENT_FIELD(key)).value = CoachDough.roundText(percents[key], 4);
  });

  $('#dough-diameter-wrap').classList.toggle('hidden', !style.pizza);
  renderDoughDiameters();
  renderDoughResult();
}

/* Diameter is an offer, for the three pizza styles: picking one sets the
 * piece weight to its suggestion, and typing a weight unpicks it. */
function renderDoughDiameters() {
  const style = CoachDough.style(dough.style);
  if (!style.pizza) return;
  chipRow($('#dough-diameter'),
    CoachDough.DIAMETERS.map((d) => ({ label: `${d} in`, d })),
    (i) => i.d === dough.diameter,
    (i) => {
      dough.diameter = i.d;
      dough.pieceGrams = CoachDough.suggestedPieceGrams(style, i.d);
      renderCookDough();
    });
}

function renderDoughResult() {
  const unit = doughUnit();
  $('#dough-summary').textContent = CoachDough.summary(dough, unit);
  $('#dough-amount-head').textContent = unit === 'oz' ? t('Ounces') : t('Grams');
  const body = $('#dough-table tbody');
  body.innerHTML = '';
  CoachDough.rows(dough).forEach((r) => {
    const tr = document.createElement('tr');
    tr.appendChild(cookEl('td', null, r.name));
    tr.appendChild(cookEl('td', null, CoachDough.amountText(r.grams, unit, r.isYeast)));
    tr.appendChild(cookEl('td', null, CoachDough.percentText(r.percent, r.isYeast)));
    body.appendChild(tr);
  });
  $('#dough-ferment-line').textContent = t(CoachDough.FERMENTATIONS
    .find((f) => f.id === dough.fermentation).line);
}

$('#dough-style').onchange = () => {
  // A style seeds every percentage and a piece weight; the yeast and the
  // fermentation the coach chose stay.
  dough = CoachDough.defaultInput($('#dough-style').value, dough.yeastType, dough.fermentation);
  renderCookDough();
};

/* A different yeast or fermentation converts the style's yeast again. Edited
 * percentages keep the other four as typed. */
function doughYeastChanged() {
  dough.yeastType = $('#dough-yeast').value;
  dough.fermentation = $('#dough-ferment').value;
  if (dough.percents) {
    dough.percents.yeast = CoachDough.convertedYeast(dough.style, dough.yeastType, dough.fermentation);
  }
  renderCookDough();
}
$('#dough-yeast').onchange = doughYeastChanged;
$('#dough-ferment').onchange = doughYeastChanged;

// Only a whole number from 1 to 24 is taken; anything else waits for the
// field to settle, then reads back as the last good value.
$('#dough-pieces').oninput = () => {
  const n = Number($('#dough-pieces').value);
  if (!Number.isInteger(n) || n < CoachDough.MIN_PIECES || n > CoachDough.MAX_PIECES) return;
  dough.pieces = n;
  renderDoughResult();
};
$('#dough-pieces').onchange = () => { $('#dough-pieces').value = dough.pieces; };

$('#dough-weight').oninput = () => {
  const v = parseFloat($('#dough-weight').value);
  if (!isFinite(v) || v <= 0) return;
  dough.pieceGrams = doughUnit() === 'oz' ? CoachDough.gramsFromOunces(v) : v;
  dough.diameter = null;
  renderDoughDiameters();
  renderDoughResult();
};
$('#dough-weight').onchange = () => {
  const v = parseFloat($('#dough-weight').value);
  if (!isFinite(v) || v <= 0) renderCookDough();
};

// Any edit takes all five fields as they stand, a blank as 0.
CoachDough.PERCENT_KEYS.forEach((key) => {
  $(DOUGH_PERCENT_FIELD(key)).oninput = () => {
    const fields = {};
    CoachDough.PERCENT_KEYS.forEach((k) => { fields[k] = $(DOUGH_PERCENT_FIELD(k)).value; });
    dough.percents = CoachDough.percentsFromFields(fields);
    renderDoughResult();
  };
});
$('#dough-p-reset').onclick = () => {
  dough.percents = null;
  renderCookDough();
};

$('#dough-share').onclick = () => shareText(CoachDough.text(dough, doughUnit()), $('#dough-share'));
$('#dough-print').onclick = () =>
  printText(CoachDough.recipeTitle(dough, doughUnit()), CoachDough.text(dough, doughUnit()));

/* An ordinary recipe, written the way the editor's Save writes one (its lines
 * through parseIngredient, through addLibraryRecipe), then opened in the
 * editor so the coach can cost it. */
$('#dough-save').onclick = () => {
  const recipe = addLibraryRecipe(CoachDough.recipeBody(dough, doughUnit(), parseIngredient));
  setCookSection('recipes');
  renderCook();
  openRecipeForm(recipe.id);
};

function renderCookPlan() {
  const select = $('#plan-client');
  select.innerHTML = '';

  if (!clients.length) {
    $('#plan-note').textContent =
      t('No clients yet. A plan is addressed to one person, so add a client first.');
    $('#plan-days').innerHTML = '';
    $('#plan-send-card').classList.add('hidden');
    $('#fill-wrap').classList.add('hidden');
    closeFill();
    return;
  }

  clients.forEach((c) => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  });

  if (!planClientId || !clients.some((c) => c.id === planClientId)) {
    planClientId = clients[0].id;
  }
  select.value = planClientId;
  select.onchange = () => {
    planClientId = select.value;
    // A review is for one client's week and goal.
    closeFill();
    $('#move-panel').classList.add('hidden');
    renderCook();
  };
  const planClient = clients.find((c) => c.id === planClientId);

  // Fill this week aims at this client's own goal. Shown whenever the plan
  // is; off, with one line saying why, with no goal or no recipe with macros.
  const fill = CoachFillWeek.availability(planClient, recipes);
  $('#fill-wrap').classList.toggle('hidden', !fill.shown);
  $('#fill-open').disabled = !fill.enabled;
  $('#fill-why').textContent = fill.line || '';
  $('#fill-why').classList.toggle('hidden', !fill.line);
  if (!fill.enabled) closeFill();

  // Road picks travel in the same link, so a coach who has only marked those
  // still has something to send.
  const picked = picksFor(planClientId).length;
  $('#plan-note').textContent = recipes.length
    ? t('Plans go to this client only. Their app refuses a plan addressed to anyone else.')
    : (picked
      ? t('No recipes yet. The road picks you marked still go in the link.')
      : t('Write a recipe first — the plan is built from them.'));
  $('#plan-send-card').classList.toggle('hidden', !recipes.length && !picked);

  const wrap = $('#plan-days');
  wrap.innerHTML = '';
  if (!recipes.length) { updatePlanSize(); return; }

  const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  // The day's totals read against the selected client's own goal, from each
  // recipe's current figures -- what the plan link sends. Two lines or none;
  // the rule and every string are plan-day-totals.js's.
  cookWeek().forEach((day) => {
    const card = cookEl('div', 'card');
    card.appendChild(cookEl('strong', null, dayWords(day)));
    const totals = CoachPlanDayTotals.dayLines(plans, planClient, day, recipeById);
    if (totals.length) {
      // Each " · " part stays whole when the line wraps, so "Fat 57 of 70 g"
      // never splits from its goal. The text is the rule's string unchanged.
      const block = cookEl('div', 'plantotals');
      totals.forEach((text) => {
        const line = cookEl('p', 'muted');
        text.split(' · ').forEach((part, i) => {
          if (i) line.appendChild(document.createTextNode(' · '));
          line.appendChild(cookEl('span', null, part));
        });
        block.appendChild(line);
      });
      card.appendChild(block);
    }

    MEALS.forEach((meal) => {
      const forSlot = plans.filter(
        (p) => p.clientId === planClientId && p.date === day && p.meal === meal);
      const row = cookEl('div', 'row planrow');
      row.appendChild(cookEl('span', 'muted', mealWord(meal)));

      // Every slot takes a dragged meal, beside whatever is there. Only a
      // drag carrying a planned meal's id is accepted, and the slot under it
      // is outlined. Move on each meal does the same without a drag.
      const carriesMeal = (event) =>
        Array.from((event.dataTransfer && event.dataTransfer.types) || []).includes(CoachPlanMove.DRAG_TYPE);
      row.ondragover = (event) => {
        if (!carriesMeal(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        row.classList.add('droptarget');
      };
      row.ondragleave = (event) => {
        if (!row.contains(event.relatedTarget)) row.classList.remove('droptarget');
      };
      row.ondrop = (event) => {
        if (!carriesMeal(event)) return;
        event.preventDefault();
        row.classList.remove('droptarget');
        moveMeal(event.dataTransfer.getData(CoachPlanMove.DRAG_TYPE), day, meal);
      };

      if (!forSlot.length) {
        const add = cookEl('button', 'chip', t('Add'));
        add.onclick = () => addPlannedMeal(day, meal);
        row.appendChild(add);
      } else {
        forSlot.forEach((p) => {
          // The meal and its Remove travel together, so a narrow screen wraps
          // them as one unit instead of stranding the button under the label.
          const line = cookEl('div', 'planmeal');
          line.appendChild(cookEl('span', null,
            `${p.recipeName} · ${servingsText(p.servings)}`));
          // The drag carries the meal's id and nothing else, under a type
          // only this page reads.
          line.draggable = true;
          line.ondragstart = (event) => {
            event.dataTransfer.setData(CoachPlanMove.DRAG_TYPE, p.id);
            event.dataTransfer.effectAllowed = 'move';
          };
          line.ondragend = () => document.querySelectorAll('.droptarget')
            .forEach((n) => n.classList.remove('droptarget'));
          const mv = cookEl('button', 'chip', t('Move'));
          mv.setAttribute('aria-label', CoachPlanMove.moveName(p.recipeName));
          mv.dataset.moveId = p.id;
          mv.onclick = () => openMovePanel(p);
          line.appendChild(mv);
          const rm = cookEl('button', 'chip', t('Remove'));
          rm.onclick = () => {
            plans = plans.filter((x) => x.id !== p.id);
            save(COOK_KEY.plans, plans);
            renderCook();
          };
          line.appendChild(rm);
          row.appendChild(line);
        });
      }
      card.appendChild(row);
    });

    wrap.appendChild(card);
  });

  updatePlanSize();
}

/* Two browser dialogs to place one dinner was the roughest edge in here, and
 * it sat in the path a coach walks most. This is the same choice made in the
 * page, where the servings you pick are reflected in the calories on every
 * row before you commit to one. */
function addPlannedMeal(day, meal) {
  openRecipePicker(day, meal, 1, (r, servings) => {
    plans.push({
      id: cookUid(),
      clientId: planClientId,
      recipeId: r.id,
      recipeName: r.name,
      date: day,
      meal,
      servings,
    });
    save(COOK_KEY.plans, plans);
    renderCook();
  });
}

/* The plan's recipe picker for one day and meal. What it returns -- a recipe
 * and the servings typed -- goes to `onPick`: Add books it, and Fill's Change
 * puts it in place of a suggestion. */
function openRecipePicker(day, meal, startServings, onPick) {
  const panel = $('#picker');
  $('#picker-title').textContent =
    `${dayWords(day)} · ${mealWord(meal)}`;
  $('#picker-servings').value = String(startServings);
  openPanel(panel, $('#picker-title'));

  const draw = () => {
    const servings = parseFloat($('#picker-servings').value) || 1;
    const list = $('#picker-list');
    list.innerHTML = '';
    [...recipes].sort((a, b) => a.name.localeCompare(b.name)).forEach((r) => {
      const row = cookEl('button', 'chip wide');
      const n = r.nutritionPerServing;
      row.textContent = CoachRecipeNutrition.hasMacros(n)
        ? `${r.name} — ${Math.round(n.calories * servings)} kcal`
        : r.name;
      row.onclick = () => {
        panel.classList.add('hidden');
        panelOpener.delete(panel);
        onPick(r, servings);
      };
      list.appendChild(row);
    });
  };

  $('#picker-servings').oninput = draw;
  draw();
}

$('#picker-cancel').onclick = () => closePanel($('#picker'));

/* ---------------- COOK: moving a planned meal ----------------
 *
 * Move on each meal, or a drag onto any meal of any shown day. Only the day
 * and meal change (plan-move.js); the plan link and the day's totals rebuild
 * from the moved meal as from any edit. A screen reader hears where it went. */

/* Says `text` once in the plan's polite live region. Emptied first, so the
 * same sentence twice is still said twice. */
function say(text) {
  const status = $('#plan-status');
  status.textContent = '';
  setTimeout(() => { status.textContent = text; }, 60);
}

function moveMeal(id, day, meal) {
  const result = CoachPlanMove.move(plans, id, planClientId, day, meal);
  if (!result.moved) return false;
  plans = result.plans;
  save(COOK_KEY.plans, plans);
  renderCook();
  say(CoachPlanMove.movedMessage(result.moved.recipeName, dayWords(day), meal));
  return true;
}

/* The way to move a meal that needs no drag: the plan's shown days and the
 * four meals, starting where the meal is, Move off until one changes. */
function openMovePanel(p) {
  const panel = $('#move-panel');
  $('#move-title').textContent = CoachPlanMove.title(p.recipeName);
  const day = $('#move-day');
  const meal = $('#move-meal');
  day.innerHTML = '';
  cookWeek().forEach((d) => {
    const o = document.createElement('option');
    o.value = d;
    o.textContent = dayWords(d);
    day.appendChild(o);
  });
  meal.innerHTML = '';
  CoachPlanMove.mealChoices().forEach((m) => {
    const o = document.createElement('option');
    o.value = m.value;
    o.textContent = m.label;
    meal.appendChild(o);
  });
  day.value = p.date;
  meal.value = p.meal;
  const go = $('#move-go');
  const sync = () => { go.disabled = !CoachPlanMove.canMove(p, day.value, meal.value); };
  day.onchange = sync;
  meal.onchange = sync;
  sync();
  go.onclick = () => {
    if (!CoachPlanMove.canMove(p, day.value, meal.value)) return;
    closePanel(panel);
    if (moveMeal(p.id, day.value, meal.value)) {
      // Back to the meal, now in its new place.
      const again = document.querySelector(`[data-move-id="${p.id}"]`);
      if (again) again.focus({ preventScroll: true });
    }
  };
  openPanel(panel, $('#move-title'));
}

$('#move-cancel').onclick = () => closePanel($('#move-panel'));

/* ---------------- COOK: Fill this week ----------------
 *
 * Picks from the coach's recipes toward the plan client's own goal, one
 * greedy pass (the kit's cook/fill-week.js), then a review where every
 * suggestion can be re-served, changed or removed. Nothing is booked until
 * "Add N meals to the plan"; Back and Cancel book nothing, and nothing is
 * sent. The meals to fill are remembered in this browser, not per client and
 * not in a backup. fill-week-plan.js holds the rules and every string. */

let fillSlots = (() => {
  try { return CoachFillWeek.readSlots(localStorage.getItem(CoachFillWeek.STORAGE_KEY)); } catch (e) {
    return CoachFillWeek.readSlots(null);
  }
})();
let fillChip = null;     // the Recipes chip: null is All, never remembered
let fillReview = null;   // the review, or null while the settings show
let fillSummary = [];

const fillMealFigures = (p) => CoachPlanDayTotals.mealFigures(p, recipeById);

function storeFillSlots() {
  try { localStorage.setItem(CoachFillWeek.STORAGE_KEY, CoachFillWeek.writeSlots(fillSlots)); } catch (e) {
    // Private browsing: the choice holds for this visit.
  }
}

function closeFill() {
  fillReview = null;
  fillSummary = [];
  const panel = $('#fill-panel');
  if (!panel.classList.contains('hidden')) closePanel(panel);
}

function openFill() {
  fillChip = null;
  fillReview = null;
  fillSummary = [];
  renderFill();
  openPanel($('#fill-panel'), $('#fill-title'));
}

function renderFill() {
  const client = clients.find((c) => c.id === planClientId);
  if (!client) return;
  $('#fill-settings').classList.toggle('hidden', !!fillReview);
  $('#fill-review').classList.toggle('hidden', !fillReview);
  if (fillReview) { renderFillReview(client); return; }

  $('#fill-intro').textContent = CoachFillWeek.intro(client);
  const slots = $('#fill-slots');
  slots.innerHTML = '';
  LiftFillWeek.MEAL_WORDS.forEach((word) => {
    const label = cookEl('label', 'fillslot');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = fillSlots.includes(word);
    box.onchange = () => {
      fillSlots = CoachFillWeek.toggleSlot(fillSlots, word);
      storeFillSlots();
      $('#fill-suggest').disabled = !fillSlots.length;
    };
    label.appendChild(box);
    label.appendChild(document.createTextNode(CoachFillWeek.slotLabel(word)));
    slots.appendChild(label);
  });

  // The list's own chips, All first; shown only when any recipe has a tag.
  const chips = CoachRecipeTags.chips(recipes);
  fillChip = LiftRecipeTags.selection(fillChip, chips);
  $('#fill-chips-wrap').classList.toggle('hidden', !chips.length);
  chipRow($('#fill-chips'),
    [{ label: t('All'), v: null }].concat(chips.map((tag) => ({ label: tag, v: tag }))),
    (i) => i.v === fillChip,
    (i) => { fillChip = i.v; renderFill(); });

  const rules = $('#fill-rules');
  rules.innerHTML = '';
  CoachFillWeek.RULES.forEach((line, i) => {
    if (i) rules.appendChild(document.createElement('br'));
    rules.appendChild(document.createTextNode(t(line)));
  });
  $('#fill-suggest').disabled = !fillSlots.length;
}

function renderFillReview(client) {
  const summary = $('#fill-summary');
  summary.innerHTML = '';
  fillSummary.forEach((line) => summary.appendChild(cookEl('p', null, line)));

  const wrap = $('#fill-days');
  wrap.innerHTML = '';
  fillReview.days.forEach((day) => {
    const block = cookEl('div', 'fillday');
    block.appendChild(cookEl('strong', null, dayWords(day)));
    // The day's lines as they would read with what is left added: the same
    // rule and figures as the plan's own day totals.
    const lines = CoachFillWeek.dayLines(fillReview, day,
      { client, plans, mealFigures: fillMealFigures });
    if (lines.length) {
      const totals = cookEl('div', 'plantotals');
      lines.forEach((text) => totals.appendChild(cookEl('p', 'muted', text)));
      block.appendChild(totals);
    }
    CoachFillWeek.dayRows(fillReview, day, { clientId: client.id, plans }).forEach((slotRow) => {
      const row = cookEl('div', 'row planrow');
      row.appendChild(cookEl('span', 'muted', CoachFillWeek.slotLabel(slotRow.slot)));
      const meals = cookEl('div', 'fillmeals');
      slotRow.planned.forEach((name) =>
        meals.appendChild(cookEl('p', 'muted', CoachFillWeek.alreadyPlanned(name))));
      slotRow.suggestions.forEach((s) => meals.appendChild(fillSuggestionLine(day, s)));
      row.appendChild(meals);
      block.appendChild(row);
    });
    wrap.appendChild(block);
  });

  const left = CoachFillWeek.count(fillReview);
  const add = $('#fill-add');
  add.textContent = CoachFillWeek.addLabel(left);
  add.classList.toggle('hidden', left === 0);
}

/* One suggestion: its recipe, a servings menu, Change and Remove. */
function fillSuggestionLine(day, s) {
  const recipe = recipeById(s.recipeId);
  const name = recipe ? recipe.name : '';
  const line = cookEl('div', 'planmeal');
  line.appendChild(cookEl('span', null, name));

  const menu = document.createElement('select');
  menu.className = 'fillservings';
  menu.setAttribute('aria-label', CoachFillWeek.servingsName(name));
  CoachFillWeek.servingOptions(s.servings).forEach((v) => {
    const o = document.createElement('option');
    o.value = String(v);
    o.textContent = servingsText(v);
    menu.appendChild(o);
  });
  menu.value = String(s.servings);
  menu.onchange = () => {
    fillReview = CoachFillWeek.setServings(fillReview, s.key, parseFloat(menu.value));
    renderFill();
    const again = document.querySelector(`[data-fill-servings="${s.key}"]`);
    if (again) again.focus({ preventScroll: true });
  };
  menu.dataset.fillServings = s.key;
  line.appendChild(menu);

  const change = cookEl('button', 'chip', t('Change'));
  change.setAttribute('aria-label', CoachFillWeek.changeName(dayWords(day), s.slot));
  change.dataset.fillChange = s.key;
  change.onclick = () => openRecipePicker(day, s.slot.toUpperCase(), s.servings, (r, servings) => {
    fillReview = CoachFillWeek.replace(fillReview, s.key, r.id, servings);
    renderFill();
    const again = document.querySelector(`[data-fill-change="${s.key}"]`);
    if (again) { again.scrollIntoView({ block: 'nearest' }); again.focus({ preventScroll: true }); }
  });
  line.appendChild(change);

  const rm = cookEl('button', 'chip', t('Remove'));
  rm.setAttribute('aria-label', CoachFillWeek.removeName(name));
  rm.onclick = () => {
    fillReview = CoachFillWeek.remove(fillReview, s.key);
    renderFill();
    $('#fill-title').focus({ preventScroll: true });
  };
  line.appendChild(rm);
  return line;
}

$('#fill-open').onclick = () => openFill();

$('#fill-suggest').onclick = () => {
  const client = clients.find((c) => c.id === planClientId);
  if (!client || !fillSlots.length) return;
  const result = LiftFillWeek.suggest(CoachFillWeek.request({
    today: todayKey(), days: cookWeek(), slots: fillSlots, client, recipes, plans,
    chip: fillChip, mealFigures: fillMealFigures,
  }));
  fillSummary = LiftFillWeek.summary(result);
  fillReview = CoachFillWeek.start(result);
  renderFill();
  $('#fill-title').focus({ preventScroll: true });
};

/* The one place Fill books anything: every suggestion left, as ordinary
 * meals for the plan client, in one save. */
$('#fill-add').onclick = () => {
  if (!fillReview || !CoachFillWeek.count(fillReview)) return;
  plans = CoachFillWeek.book(plans, fillReview, planClientId, recipeById, cookUid);
  save(COOK_KEY.plans, plans);
  closeFill();
  renderCook();
};

// Back drops the suggestions; Suggest runs again from the plan as it is.
$('#fill-back').onclick = () => {
  fillReview = null;
  fillSummary = [];
  renderFill();
  $('#fill-title').focus({ preventScroll: true });
};
$('#fill-cancel').onclick = () => closeFill();
$('#fill-cancel-settings').onclick = () => closeFill();

/* Mail clients wrap and corrupt very long links. The same 16k ceiling the
 * outbound log format works to applies here. */
const RISKY_LINK_LENGTH = 16000;

/* What is actually in this client's plan, in words. The email says it and the
 * import screen on the other end repeats it, which is what makes a client
 * running an older LIFT — one that reads meals but not training — a visible
 * mismatch rather than a silent loss. */
function planContents(clientId) {
  const meals = plans.filter((p) => p.clientId === clientId).length;
  const trained = sessions.filter((k) => k.clientId === clientId).length;
  const picks = picksFor(clientId).length;
  const parts = [];
  if (meals) parts.push(tn(meals, '{n} meal', '{n} meals'));
  if (trained) parts.push(tn(trained, '{n} session', '{n} sessions'));
  if (picks) parts.push(tn(picks, '{n} road pick', '{n} road picks'));
  if (parts.length < 2) return parts.join('');
  if (parts.length === 2) return t('{a} and {b}', { a: parts[0], b: parts[1] });
  return t('{a}, {b} and {c}', { a: parts[0], b: parts[1], c: parts[2] });
}

function mailPlan(clientId, link) {
  const client = clients.find((c) => c.id === clientId);
  const who = settings.name || t('your coach');
  const contents = planContents(clientId);
  const meals = plans.filter((p) => p.clientId === clientId).length;

  const subject = encodeURIComponent(t('Your week from {who}', { who }));
  const vars = { greeting: client ? client.name : t('Hi'), contents, link, who };
  const body = encodeURIComponent(meals
    ? t('{greeting},\n\nHere\'s your week — {contents}. Open this on your phone and LIFT will '
      + 'take it in, shopping list and all.\n\n{link}\n\n'
      + 'Nothing in that link goes to a server. It travels in the part of the '
      + 'address browsers never send.\n\n{who}\n', vars)
    : t('{greeting},\n\nHere\'s your week — {contents}. Open this on your phone and LIFT will '
      + 'take it in.\n\n{link}\n\n'
      + 'Nothing in that link goes to a server. It travels in the part of the '
      + 'address browsers never send.\n\n{who}\n', vars));
  location.href = `mailto:?subject=${subject}&body=${body}`;
}

async function updatePlanSize() {
  const link = await encodePlan(planClientId);
  const note = $('#plan-size');
  if (!link) {
    note.textContent = t('Nothing planned for this client yet.');
    return;
  }
  const kb = (link.length / 1024).toFixed(1);
  note.textContent = `${planContents(planClientId)} · ` + (link.length > RISKY_LINK_LENGTH
    ? t('{kb} KB — long enough that some mail apps will break it. Send fewer days, or fewer recipes with long ingredient lists.', { kb })
    : t('{kb} KB — comfortably inside what an email will carry.', { kb }));
}

$('#plan-copy').onclick = async () => {
  const link = await sendPlan(planClientId);
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link);
    $('#plan-copy').textContent = t('Copied');
    setTimeout(() => { $('#plan-copy').textContent = t('Copy plan link'); }, 1500);
  } catch (e) {
    alert(t('Copying was blocked by the browser. The link is:\n\n{link}', { link }));
  }
};

$('#plan-mail').onclick = async () => {
  const link = await sendPlan(planClientId);
  if (!link) return;
  mailPlan(planClientId, link);
};

/* ---------------- road picks ----------------
 *
 * The items a coach is happy with at the places a client stops on the road.
 *
 * In Cook, beside the week and the shopping list, rather than on the client's
 * page: that page is a record of what a client did, and this is something the
 * coach makes for them -- addressed to one person and sent in the same plan
 * link as the rest of Cook. Train would have been the other candidate and is
 * the wrong half of the app; this is food.
 *
 * A pick says "this fits how I want you eating on the road" and nothing about
 * calories or macros: LIFT already ranks Road Food against what is left of the
 * client's day, and a pick floats to the top of that list, labelled, without
 * re-ranking the numbers underneath or hiding anything that fits. Nothing here
 * or there judges what a client ate against what was picked.
 */

/* Which place cards are open, so ticking an item does not fold them all up
 * when the section re-renders. */
let roadOpenPlaces = {};

function renderCookRoad() {
  const select = $('#road-client');
  const body = $('#road-body');
  select.innerHTML = '';
  body.innerHTML = '';

  if (!clients.length) {
    $('#road-note').textContent =
      t('No clients yet. Picks are made for one person, so add a client first.');
    return;
  }

  clients.forEach((c) => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  });
  if (!planClientId || !clients.some((c) => c.id === planClientId)) {
    planClientId = clients[0].id;
  }
  select.value = planClientId;
  select.onchange = () => { planClientId = select.value; renderCook(); };

  $('#road-note').textContent = t('Marked here, sent with the plan link. In LIFT they '
    + 'sit at the top of that place’s list, named as yours. The ranking underneath '
    + 'is unchanged, and nothing that fits is hidden.');

  if (!roadData) {
    if (roadError) {
      const card = cookEl('div', 'card');
      card.appendChild(cookEl('p', null, t('The Road Food list could not load.')));
      card.appendChild(cookEl('p', 'muted', t('It is part of the app, so this is either a '
        + 'connection that dropped before it was cached or a bad install ({error}).', { error: roadError.message })));
      const retry = cookEl('button', 'ghost wide', t('Try again'));
      retry.onclick = () => { roadError = null; loadRoadFood().then(renderCook, renderCook); renderCook(); };
      card.appendChild(retry);
      body.appendChild(card);
      return;
    }
    body.appendChild(cookEl('p', 'muted', t('Loading the Road Food list…')));
    loadRoadFood().then(renderCook, renderCook);
    return;
  }

  const ids = picksFor(planClientId);
  const client = clients.find((c) => c.id === planClientId);
  const summary = CoachRoadPicks.summary(ids, roadData);
  const head = cookEl('div', 'card');
  head.appendChild(cookEl('div', null, summary
    ? t('{summary} picked for {name}.', { summary, name: client ? client.name : t('this client') })
    : t('Nothing picked for {name} yet.', { name: client ? client.name : t('this client') })));
  const missing = CoachRoadPicks.missing(ids, roadData);
  if (missing.length) {
    // A pick for an item this copy of the file no longer lists. It still
    // travels: the client's app is the one that knows what its own menus hold,
    // and it skips what it cannot find rather than drawing a broken row.
    head.appendChild(cookEl('p', 'muted',
      tn(missing.length, '{n} more pick is not on the '
      + 'menus this copy has. They still travel; an app skips what it cannot find.',
      '{n} more picks are not on the '
      + 'menus this copy has. They still travel; an app skips what it cannot find.')));
  }
  if (ids.length) {
    const clear = cookEl('button', 'ghost wide', t('Clear these picks'));
    clear.onclick = () => {
      if (!confirm(t('Clear every road pick for {name}?', { name: client ? client.name : t('this client') }))) return;
      setPicksFor(planClientId, []);
      renderCook();
    };
    head.appendChild(clear);
  }
  body.appendChild(head);

  roadData.chains.forEach((chain) => {
    body.appendChild(roadPlaceCard(chain.id, chain.name, chain.items || [], ids, false,
      CoachRoadPicks.dateLine(chain, CoachI18n.dateLocale())));
  });
  if (roadData.snacks.length) {
    const snacks = roadData.snacks.slice().sort((a, b) =>
      String(a.category || '').localeCompare(String(b.category || ''))
      || String(a.name || '').localeCompare(String(b.name || '')));
    body.appendChild(roadPlaceCard('snacks', t('Gas station'), snacks, ids, true));
  }
}

/* One place: a fold with its items, each a tick. Folded by default -- eight
 * chains and twenty-two snacks is a scroll nobody asked for. */
function roadPlaceCard(placeId, name, items, ids, showCategory, dates) {
  const card = cookEl('details', 'card roadplace');
  card.open = !!roadOpenPlaces[placeId];
  card.ontoggle = () => { roadOpenPlaces[placeId] = card.open; };

  const head = document.createElement('summary');
  // The chain's two dates under its name: when its chart says it was written,
  // and when someone read it. Said, never warned about -- see road-picks.js.
  const title = cookEl('span', 'roadplacename', name);
  if (dates) title.appendChild(cookEl('span', 'muted roadplacedates', dates));
  head.appendChild(title);
  const picked = CoachRoadPicks.countIn(ids, items);
  head.appendChild(cookEl('span', 'muted',
    picked ? t('{picked} of {all} picked', { picked, all: items.length })
      // Always "items" in English, as it always was; Spanish by its own rule.
      : tn(items.length, '{n} items', '{n} items')));
  card.appendChild(head);

  const all = cookEl('div', 'chips');
  const pickAll = cookEl('button', 'chip', t('Pick all'));
  pickAll.onclick = () => {
    setPicksFor(planClientId, CoachRoadPicks.toggleAll(picksFor(planClientId), items, true));
    renderCook();
  };
  const none = cookEl('button', 'chip', t('Clear'));
  none.disabled = !picked;
  none.onclick = () => {
    setPicksFor(planClientId, CoachRoadPicks.toggleAll(picksFor(planClientId), items, false));
    renderCook();
  };
  all.appendChild(pickAll);
  all.appendChild(none);
  card.appendChild(all);

  items.forEach((item) => card.appendChild(roadPickRow(item, ids, showCategory)));
  return card;
}

/* One item: the tick, the name, and the figures plainly. No colour, no
 * threshold, nothing ranked -- the ranking is the client's app's job, against
 * a day this screen knows nothing about. */
function roadPickRow(item, ids, showCategory) {
  const row = cookEl('label', 'roadpick');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = ids.indexOf(item.id) !== -1;
  box.onchange = () => {
    setPicksFor(planClientId, CoachRoadPicks.toggle(picksFor(planClientId), item.id, box.checked));
    renderCook();
  };
  row.appendChild(box);

  const text = cookEl('div', 'roadpicktext');
  text.appendChild(cookEl('div', null, item.name));
  // Blank stays blank: an item with no figure says so rather than showing 0.
  const bits = [
    item.kcal == null ? t('kcal not listed') : `${Math.round(item.kcal)} kcal`,
    item.proteinG == null ? t('protein not listed') : t('P {protein} g', { protein: Math.round(item.proteinG) }),
  ];
  if (item.serving) bits.push(item.serving);
  if (showCategory && item.category) bits.unshift(item.category);
  text.appendChild(cookEl('div', 'muted', bits.join(' · ')));
  if (item.modification) text.appendChild(cookEl('div', 'muted', item.modification));
  row.appendChild(text);
  return row;
}

/* The shopping list for one client: the lines their planned week needs,
 * and what the coach wrote on it -- items added by hand or from a recipe,
 * a note on any line, a tick on any line. The derived lines come and go with
 * the plan; the added items and notes stay until the coach removes them. The
 * rules are shopping.js's; this draws them and saves. */
let shopNoteOpen = null;

function renderCookShopping() {
  const select = $('#shop-client');
  const body = $('#shop-body');
  select.innerHTML = '';

  if (!clients.length) {
    $('#shop-note').textContent =
      t('No clients yet. A shopping list is made for one person, so add a client first.');
    body.classList.add('hidden');
    return;
  }
  body.classList.remove('hidden');

  clients.forEach((c) => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  });
  if (!planClientId || !clients.some((c) => c.id === planClientId)) {
    planClientId = clients[0].id;
  }
  select.value = planClientId;
  select.onchange = () => { planClientId = select.value; shopNoteOpen = null; renderCook(); };

  const client = clients.find((c) => c.id === planClientId);
  $('#shop-note').textContent =
    t('What {name} needs for the week you planned. '
    + 'It goes with the plan link — you do not have to send this separately. '
    + 'Items you add and notes stay on this device; share or print the list to pass them on.',
    { name: client ? client.name : t('this client') });

  const rows = shoppingRows(planClientId);
  const grouped = shoppingByAisle();
  $('#shop-by-aisle').checked = grouped;
  const list = $('#shop-list');
  list.innerHTML = '';
  if (!rows.length) {
    list.appendChild(cookEl('p', 'muted',
      t('Nothing planned for this client, so there is nothing to buy yet.')));
  }
  // Grouped, each aisle with a line gets its heading and its lines in the
  // list's own order; an empty aisle shows nothing. Not grouped, the flat
  // list it always was.
  CoachShopping.sections(rows, grouped).forEach((section) => {
    if (section.title) list.appendChild(cookEl('h3', 'aislehead', t(section.title)));
    section.rows.forEach((row) => list.appendChild(shoppingRow(row)));
  });

  const anyTicked = rows.some((r) => r.checked);
  $('#shop-clear').disabled = !anyTicked;
  $('#shop-share').disabled = !rows.length;
  $('#shop-print').disabled = !rows.length;
}

/* One client's lines as the screen shows them and the text prints them,
 * each with its aisle (shopping.js decides it; parseIngredient reads an added
 * line's item). */
function shoppingRows(clientId) {
  const mine = plans.filter((p) => p.clientId === clientId);
  return CoachShopping.rows(buildShoppingList(mine, recipeById),
    shoppingItems, shoppingNotes, shoppingTicks, clientId, parseIngredient);
}

/* "Group by aisle": on unless this device turned it off. A setting of this
 * browser's, like the appearance, so it is not in a backup and every client's
 * list follows it. */
const SHOP_BY_AISLE_KEY = 'coach.shoppingByAisle';

function shoppingByAisle() {
  try {
    return CoachShopping.groupingOn(localStorage.getItem(SHOP_BY_AISLE_KEY));
  } catch (e) {
    return true;
  }
}

$('#shop-by-aisle').onchange = () => {
  try {
    localStorage.setItem(SHOP_BY_AISLE_KEY, $('#shop-by-aisle').checked ? 'true' : 'false');
  } catch (e) { /* the switch still applies until the page closes */ }
  renderCook();
};

/* A line: the tick, the name with its amounts and note under it, then Note
 * and, for a line the coach added, Remove. */
function shoppingRow(row) {
  const wrap = cookEl('div', 'shoprow' + (row.checked ? ' ticked' : ''));
  const main = cookEl('label', 'shopline');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = row.checked;
  box.onchange = () => {
    shoppingTicks = CoachShopping.setTick(shoppingTicks, planClientId, row.tickKey, box.checked);
    saveShopping();
    renderCook();
  };
  main.appendChild(box);
  const text = cookEl('div', 'shoptext');
  text.appendChild(cookEl('div', 'shopname', row.name));
  const detail = CoachShopping.detail(row);
  if (detail) text.appendChild(cookEl('div', 'muted', detail));
  if (row.note) text.appendChild(cookEl('div', 'muted shopnotetext', row.note));
  main.appendChild(text);
  wrap.appendChild(main);

  const actions = cookEl('div', 'shopactions');
  const noteButton = cookEl('button', 'chip', t('Note'));
  noteButton.setAttribute('aria-label', t('Note on {name}', { name: row.name }));
  noteButton.setAttribute('aria-expanded', String(shopNoteOpen === row.tickKey));
  noteButton.onclick = () => {
    shopNoteOpen = shopNoteOpen === row.tickKey ? null : row.tickKey;
    renderCook();
    if (shopNoteOpen) {
      const field = document.getElementById('shop-note-field');
      if (field) field.focus();
    }
  };
  actions.appendChild(noteButton);
  if (row.added) {
    const remove = cookEl('button', 'chip', t('Remove'));
    remove.setAttribute('aria-label', t('Remove {name}', { name: row.name }));
    remove.onclick = () => {
      const after = CoachShopping.removeItem(shoppingItems, shoppingTicks, row.id);
      shoppingItems = after.items;
      shoppingTicks = after.ticks;
      if (shopNoteOpen === row.tickKey) shopNoteOpen = null;
      saveShopping();
      renderCook();
    };
    actions.appendChild(remove);
  }
  wrap.appendChild(actions);

  // One note field open at a time. Saved on Enter or on leaving the field; an
  // empty note removes the note.
  if (shopNoteOpen === row.tickKey) {
    const field = document.createElement('input');
    field.type = 'text';
    field.id = 'shop-note-field';
    field.className = 'shopnotefield';
    field.placeholder = t('Add a note');
    field.setAttribute('aria-label', t('Note on {name}', { name: row.name }));
    field.value = row.note || '';
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      if (row.added) {
        shoppingItems = CoachShopping.setItemNote(shoppingItems, row.id, field.value);
      } else {
        shoppingNotes = CoachShopping.setNote(shoppingNotes, planClientId, row.tickKey, field.value);
      }
      shopNoteOpen = null;
      saveShopping();
      renderCook();
    };
    field.onkeydown = (event) => {
      if (event.key === 'Enter') { event.preventDefault(); commit(); }
      if (event.key === 'Escape') { done = true; shopNoteOpen = null; renderCook(); }
    };
    field.onblur = commit;
    wrap.appendChild(field);
  }
  return wrap;
}

function addTypedShoppingItem() {
  const field = $('#shop-add-text');
  const item = CoachShopping.newItem(field.value, planClientId, Date.now(), newId());
  if (!item || !planClientId) return;
  shoppingItems = shoppingItems.concat([item]);
  saveShopping();
  field.value = '';
  renderCook();
  $('#shop-add-text').focus();
}

$('#shop-add').onclick = addTypedShoppingItem;
$('#shop-add-text').onkeydown = (event) => {
  if (event.key === 'Enter') { event.preventDefault(); addTypedShoppingItem(); }
};

/* Clear ticks, for this client only: unticks their lines and removes the
 * items they added that were ticked. */
$('#shop-clear').onclick = () => {
  const after = CoachShopping.clearTicks(shoppingItems, shoppingTicks, planClientId);
  shoppingItems = after.items;
  shoppingTicks = after.ticks;
  saveShopping();
  renderCook();
};

/* The list as text, in the order the screen shows it, notes and ticks
 * included. Neither is a send, and neither reaches the plan link. */
$('#shop-share').onclick = () =>
  shareText(CoachShopping.text(shoppingRows(planClientId), shoppingByAisle()), $('#shop-share'));
$('#shop-print').onclick = () => {
  const client = clients.find((c) => c.id === planClientId);
  printText(client ? t('Shopping list - {name}', { name: client.name }) : t('Shopping list'),
    CoachShopping.text(shoppingRows(planClientId), shoppingByAisle()));
};

/* "Add ingredients to the list" on a recipe card: the recipe at the servings
 * asked for, through the aggregate the plan's list uses, one added item a
 * line. It goes to the client Cook is planning for; with none chosen yet, the
 * panel asks which. */
let shopAddRecipeId = null;

function openAddIngredients(recipe, opener) {
  shopAddRecipeId = recipe.id;
  const panel = $('#shop-add-one');
  $('#shop-add-one-title').textContent = recipe.name;
  $('#shop-add-servings').value = recipe.servings > 0 ? recipe.servings : 1;

  const chosen = planClientId && clients.find((c) => c.id === planClientId);
  const select = $('#shop-add-client');
  select.innerHTML = '';
  clients.forEach((c) => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  });
  $('#shop-add-client-wrap').classList.toggle('hidden', !!chosen);
  $('#shop-add-for').textContent = chosen ? t('Adds to {name}\'s shopping list.', { name: chosen.name }) : '';
  $('#shop-add-for').classList.toggle('hidden', !chosen);
  $('#shop-add-go').onclick = () => {
    const clientId = chosen ? chosen.id : select.value;
    const servings = parseFloat($('#shop-add-servings').value);
    if (!clientId || !(servings > 0)) return;
    const lines = buildRecipeShoppingList(recipeById(shopAddRecipeId), servings);
    const after = CoachShopping.addLines(shoppingItems, lines, clientId, Date.now(), newId);
    shoppingItems = after.items;
    saveShopping();
    planClientId = clientId;
    closePanel(panel);
    // Said on the button that asked, as Share says "Copied".
    if (opener && opener.isConnected) {
      const label = opener.textContent;
      const spoken = opener.getAttribute('aria-label');
      const message = CoachShopping.addedMessage(after.added);
      opener.textContent = message;
      opener.setAttribute('aria-label', message);
      setTimeout(() => {
        opener.textContent = label;
        opener.setAttribute('aria-label', spoken);
      }, 2000);
    }
  };
  openPanel(panel, $('#shop-add-one-title'));
}

$('#shop-add-cancel').onclick = () => closePanel($('#shop-add-one'));

/* "Add all to the list", under a selected tag chip: the recipes the list shows
 * (the chip and the search both apply), each at the servings the coach picks,
 * in one aggregate -- the one the plan's list and "Add ingredients" use -- as
 * added items. Like "Add ingredients" it goes to the client Cook is planning
 * for; with none chosen yet, the panel asks which. add-all.js has the rules. */
function openAddAll(tag, shown, opener) {
  const panel = $('#add-all-panel');
  $('#add-all-heading').textContent = CoachAddAll.heading(tag, shown.length);
  const servings = {};
  const list = $('#add-all-list');
  list.innerHTML = '';
  shown.forEach((r) => {
    servings[r.id] = CoachAddAll.startServings(r);
    const row = cookEl('div', 'row addallrow');
    row.appendChild(cookEl('span', null, r.name));
    if ((r.ingredients || []).length) {
      // The control "Add ingredients to the list" has: by 0.5, from the
      // recipe's own servings, never below 0.5.
      const field = document.createElement('input');
      field.type = 'number';
      field.inputMode = 'decimal';
      field.step = String(CoachAddAll.STEP);
      field.min = String(CoachAddAll.MIN);
      field.value = String(servings[r.id]);
      field.setAttribute('aria-label', t('Servings of {name}', { name: r.name }));
      field.onchange = () => {
        servings[r.id] = CoachAddAll.clamp(parseFloat(field.value));
        field.value = String(servings[r.id]);
      };
      row.appendChild(field);
      row.appendChild(cookEl('span', 'muted', t('servings')));
    } else {
      row.appendChild(cookEl('span', 'muted', t(CoachAddAll.NO_INGREDIENTS)));
    }
    list.appendChild(row);
  });

  const chosen = planClientId && clients.find((c) => c.id === planClientId);
  const select = $('#add-all-client');
  select.innerHTML = '';
  clients.forEach((c) => {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  });
  $('#add-all-client-wrap').classList.toggle('hidden', !!chosen);
  $('#add-all-for').textContent = chosen ? t('Adds to {name}\'s shopping list.', { name: chosen.name }) : '';
  $('#add-all-for').classList.toggle('hidden', !chosen);
  $('#add-all-go').disabled = !clients.length;
  $('#add-all-go').onclick = () => {
    const clientId = chosen ? chosen.id : select.value;
    if (!clientId) return;
    const after = CoachAddAll.add(shoppingItems, shown, servings, clientId, Date.now(), newId,
      aggregateShopping);
    shoppingItems = after.items;
    saveShopping();
    planClientId = clientId;
    closePanel(panel);
    // Said on the button that asked, as "Add ingredients" says it.
    if (opener && opener.isConnected) {
      const label = opener.textContent;
      const message = CoachShopping.addedMessage(after.added);
      opener.textContent = message;
      setTimeout(() => { opener.textContent = label; }, 2000);
    }
  };
  openPanel(panel, $('#add-all-title'));
}

$('#add-all-cancel').onclick = () => closePanel($('#add-all-panel'));

/* ---------------- TRAIN ----------------
 *
 * The other half of the trainer's job. A coach writes workout templates,
 * schedules them across a client's week, and sends them in the same link the
 * meals ride in.
 *
 * Prescriptions use the same set shape as logged sets — see PLAN-FORMAT.md.
 * A prescription and the log that answers it being the same shape is what
 * lets "asked for" and "did" sit next to each other without transposing.
 */

/** Templates, e.g. "Lower A". Written once and scheduled many times. */
let workouts = load(TRAIN_KEY.workouts, []);
/** Scheduled sessions, each tagged with the client it is for. */
let sessions = load(TRAIN_KEY.sessions, []);

const workoutById = (id) => workouts.find((w) => w.id === id);

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

/* ---------------- exercise library ---------------- */

/* 873 exercises from free-exercise-db, the same library the iOS build picks
 * from. Fetched on first use rather than at boot: a coach who only writes
 * meal plans should never pay for it. */
let exerciseLibrary = null;
let libraryError = null;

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

/** Equipment worth a filter chip. The long tail stays reachable by typing. */
const EQUIPMENT_FILTERS = ['barbell', 'dumbbell', 'machine', 'cable', 'body only', 'kettlebells'];

function searchExercises(query, equipment) {
  if (!exerciseLibrary) return [];
  const needle = query.trim().toLowerCase();
  return exerciseLibrary
    .filter((x) => !equipment || x.equipment === equipment)
    .filter((x) => !needle
      || x.name.toLowerCase().includes(needle)
      || x.muscle.toLowerCase().includes(needle))
    .slice(0, 40);
}

/** Title case, because the library stores equipment lowercase. */
const titleCase = (text) => (text || '').replace(/\b[a-z]/g, (c) => c.toUpperCase());

/* ---------------- prescriptions ---------------- */

/** One line per exercise: "3 × 225 × 5", "3 × 30 × 8 each side + 1 L".
 *  The rules, and the tests, are in prescriptions.js. */
const exerciseSummary = (exercise) => CoachPrescriptions.summary(exercise);

/* ---------------- TRAIN views ---------------- */

let trainSection = 'workouts';
let editingWorkoutId = null;
/** The workout being edited, held apart from storage until Save. */
let workoutDraft = null;
let trainClientId = null;
let exerciseFilter = '';

function renderTrain() {
  chipRow($('#train-sections'),
    [{ label: t('Workouts'), v: 'workouts' }, { label: t('Plan'), v: 'plan' }],
    (i) => i.v === trainSection,
    (i) => {
      trainSection = i.v;
      $('#workout-form').classList.add('hidden');
      $('#exercise-picker').classList.add('hidden');
      renderTrain();
    });

  $('#train-workouts').classList.toggle('hidden', trainSection !== 'workouts');
  $('#train-plan').classList.toggle('hidden', trainSection !== 'plan');

  if (trainSection === 'workouts') renderWorkoutList();
  if (trainSection === 'plan') renderTrainPlan();
}

function renderWorkoutList() {
  const list = $('#workout-list');
  list.innerHTML = '';

  if (!workouts.length) {
    list.appendChild(cookEl('p', 'muted',
      t('No workouts yet. Build one and you can schedule it across a client’s '
      + 'week as often as you like.')));
    return;
  }

  workouts.forEach((workout) => {
    const card = cookEl('div', 'card');
    card.appendChild(cookEl('strong', null, workout.name));
    const count = (workout.exercises || []).length;
    card.appendChild(cookEl('p', 'muted',
      tn(count, '{n} exercise', '{n} exercises') + ' · '
      // Always "sets" in English, as it always was; Spanish by its own rule.
      + tn((workout.exercises || []).reduce((sum, e) => sum + (e.sets || []).length, 0), '{n} sets', '{n} sets')));

    // A superset or circuit is named once, above its first member, and each
    // member carries its place in it: "Superset A", then "A1 · …", "A2 · …".
    const labels = CoachPrescriptions.groupLabels(workout.exercises || []);
    (workout.exercises || []).forEach((exercise, i) => {
      const label = labels[i];
      if (label && label.first) card.appendChild(cookEl('div', 'setline group-label', label.group));
      const row = cookEl('div', 'setline');
      const title = exercise.equipment ? `${exercise.name} (${exercise.equipment})` : exercise.name;
      row.appendChild(cookEl('b', null, label ? `${label.member} · ${title}` : title));
      row.appendChild(document.createTextNode(' — ' + exerciseSummary(exercise)));
      card.appendChild(row);
    });

    const edit = cookEl('button', 'chip', t('Edit'));
    edit.onclick = () => openWorkoutForm(workout.id);
    card.appendChild(edit);

    const dup = cookEl('button', 'chip', t('Duplicate'));
    dup.setAttribute('aria-label', t('Duplicate {name}', { name: workout.name }));
    dup.onclick = () => duplicateWorkout(workout.id);
    card.appendChild(dup);

    const send = cookEl('button', 'chip', t('Send'));
    send.onclick = () => openSendPanel(
      workout.name,
      t('The workout "{name}"', { name: workout.name }),
      (clientId) => encodeLibrary(clientId, { workoutIds: [workout.id] }));
    card.appendChild(send);

    list.appendChild(card);
  });
}

function openWorkoutForm(id) {
  editingWorkoutId = id;
  const existing = id ? workoutById(id) : null;
  // Deep copy: abandoning an edit must leave the stored workout untouched, and
  // the sets are nested deep enough that a shallow copy would not.
  workoutDraft = existing
    ? JSON.parse(JSON.stringify(existing))
    : { id: newId(), name: '', exercises: [] };

  $('#w-name').value = workoutDraft.name;
  $('#w-delete').classList.toggle('hidden', !existing);
  $('#workout-form').classList.remove('hidden');
  $('#train-workouts').classList.add('hidden');
  renderWorkoutEditor();
  $('#workout-form').scrollIntoView({ block: 'nearest' });
}

/* Duplicate on a workout card: a new workout with the kit's copy name, every
 * exercise and set, each side, named sides, supersets and circuits, and drop
 * and rest-pause sets (all fields of the workout, so they come with it;
 * duplicate.js), saved at once and opened in the editor, as New workout is.
 * Its scheduled days stay with the original. */
function duplicateWorkout(id) {
  const original = workoutById(id);
  if (!original) return;
  const copy = CoachDuplicate.workout(original, workouts, newId);
  workouts.push(copy);
  save(TRAIN_KEY.workouts, workouts);
  openWorkoutForm(copy.id);
}

function closeWorkoutForm() {
  editingWorkoutId = null;
  workoutDraft = null;
  $('#workout-form').classList.add('hidden');
  $('#exercise-picker').classList.add('hidden');
  $('#train-workouts').classList.remove('hidden');
  renderTrain();
}

/* ---------------- sides in the editor ----------------
 *
 * "Each side" is per exercise and means every set is done on both sides, so
 * "3 × 8 each side" stays three rows. It starts ticked when the name reads
 * unilateral -- LIFT's own guess, CoachSides.looksUnilateral -- and once the
 * coach has ticked or unticked it for a lift, that choice is what the next
 * copy of the lift starts with. Kept in settings, keyed like LIFT keys its
 * per-side preference (name|equipment), so it rides in a backup.
 *
 * A set naming a side is the asymmetric case, and the Both / L / R control
 * that sets it stays out of sight until the exercise is each side or the coach
 * asks for it with "Set a side" -- so a bench press editor looks exactly as it
 * always did. */

const eachSideKey = (exercise) =>
  `${(exercise.name || '').trim()}|${(exercise.equipment || '').trim()}`.toLowerCase();

function eachSideDefault(exercise) {
  const chosen = (settings.eachSide || {})[eachSideKey(exercise)];
  return typeof chosen === 'boolean' ? chosen : CoachSides.looksUnilateral(exercise.name);
}

function setEachSide(exercise, on) {
  if (on) exercise.eachSide = true;
  else delete exercise.eachSide;
  settings.eachSide = { ...(settings.eachSide || {}), [eachSideKey(exercise)]: on };
  saveSettings();
}

/* Exercises whose coach tapped "Set a side". Not stored: once a set names a
 * side the control stays because of that, and an untouched tap is nothing. */
const sidesAsked = new WeakSet();

const showsSides = (exercise) => exercise.eachSide === true
  || CoachSides.anySided(exercise.sets) || sidesAsked.has(exercise);

const SIDE_CHOICES = [
  { v: null, label: 'Both', name: 'Both sides' },
  { v: 'left', label: 'L', name: 'Left' },
  { v: 'right', label: 'R', name: 'Right' },
];

/** Both / L / R for one set: three buttons in a group, the pressed one filled. */
function sideControl(set, setNumber, onChange) {
  const group = cookEl('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('Side for set {n}', { n: setNumber }));
  const current = CoachSides.of(set);
  SIDE_CHOICES.forEach((choice) => {
    const button = cookEl('button', null, t(choice.label));
    button.type = 'button';
    button.setAttribute('aria-label', t(choice.name));
    button.setAttribute('aria-pressed', String(current === choice.v));
    button.onclick = () => {
      if (choice.v) set.side = choice.v;
      else delete set.side;
      onChange();
    };
    group.appendChild(button);
  });
  return group;
}

/* ---------------- set types in the editor ----------------
 *
 * Two more controls, kept out of the way in the same manner as sides.
 * "Superset with next" sits beside "Each side" on every exercise but the last,
 * and joins this exercise to the next one -- or splits them, when they are
 * already together. Joining onto a superset makes a circuit. The rules, and
 * the tests, are CoachPrescriptions.setGroupedWithNext.
 *
 * A set's kind -- Straight / Drop / Rest-pause -- is a control on every set
 * but the first, which has nothing before it to drop from or pause after. Like
 * the side control it stays out of sight until a set has a kind or the coach
 * asks for it with "Drop / rest-pause", so an editor for straight sets looks
 * as it always did. */

/* Exercises whose coach tapped "Drop / rest-pause". Not stored, for the
 * reason sidesAsked is not. */
const kindsAsked = new WeakSet();

const showsKinds = (exercise) => kindsAsked.has(exercise)
  || (exercise.sets || []).some((set, i) => i > 0 && CoachPrescriptions.kindOf(set));

const KIND_CHOICES = [
  { v: null, label: 'Straight', name: 'Straight set' },
  { v: 'drop', label: 'Drop', name: 'Drop set: no rest before it' },
  { v: 'restPause', label: 'Rest-pause', name: 'Rest-pause: a short pause before it' },
];

/** Straight / Drop / Rest-pause for one set, built like the side control. */
function kindControl(set, setNumber, onChange) {
  const group = cookEl('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('Type of set {n}', { n: setNumber }));
  const current = CoachPrescriptions.kindOf(set);
  KIND_CHOICES.forEach((choice) => {
    const button = cookEl('button', null, t(choice.label));
    button.type = 'button';
    button.setAttribute('aria-label', t(choice.name));
    button.setAttribute('aria-pressed', String(current === choice.v));
    button.onclick = () => {
      if (choice.v) set.kind = choice.v;
      else delete set.kind;
      onChange();
    };
    group.appendChild(button);
  });
  return group;
}

/* The set editor.
 *
 * Every field is optional on purpose: "five reps, you pick the weight" is a
 * real prescription, and so is a ten-minute row with no reps at all. Blank
 * means unprescribed, never zero. */
function renderWorkoutEditor(focusAfter) {
  const wrap = $('#w-exercises');
  wrap.innerHTML = '';
  if (!workoutDraft) return;

  const labels = CoachPrescriptions.groupLabels(workoutDraft.exercises);
  workoutDraft.exercises.forEach((exercise, exerciseIndex) => {
    const card = cookEl('div', 'card');

    // "Superset A · A1" on a grouped exercise; nothing on any other.
    const label = labels[exerciseIndex];
    if (label) card.appendChild(cookEl('p', 'group-label', `${label.group} · ${label.member}`));

    const head = cookEl('div', 'statline');
    head.appendChild(cookEl('strong', null,
      exercise.equipment ? `${exercise.name} (${exercise.equipment})` : exercise.name));
    const remove = cookEl('button', 'chip', t('Remove'));
    remove.onclick = () => {
      workoutDraft.exercises.splice(exerciseIndex, 1);
      // Removing the middle of a superset leaves a group of one, which is no
      // group; the middle of a circuit leaves a superset.
      CoachPrescriptions.regroup(workoutDraft.exercises);
      renderWorkoutEditor();
    };
    head.appendChild(remove);
    card.appendChild(head);

    // What the exercise asks for, in words: "3 × 30 × 8 each side + 1 L".
    // Kept current as the numbers are typed, not only on the next render.
    const summary = cookEl('p', 'muted', exerciseSummary(exercise));
    const resummarise = () => { summary.textContent = exerciseSummary(exercise); };
    card.appendChild(summary);

    const each = exercise.eachSide === true;
    const toggle = cookEl('button', 'chip' + (each ? ' on' : ''), t('Each side'));
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(each));
    toggle.title = each
      ? t('Every set is done on both sides')
      : t('Count these sets once for each side');
    toggle.onclick = () => {
      setEachSide(exercise, !each);
      renderWorkoutEditor({ exercise: exerciseIndex, control: 'each' });
    };
    toggle.dataset.focus = `${exerciseIndex}:each`;
    const sideRow = cookEl('div', 'chips');
    sideRow.appendChild(toggle);

    // The last exercise has no next to join.
    if (exerciseIndex + 1 < workoutDraft.exercises.length) {
      const joined = CoachPrescriptions.groupedWithNext(workoutDraft.exercises, exerciseIndex);
      const superset = cookEl('button', 'chip' + (joined ? ' on' : ''), t('Superset with next'));
      superset.type = 'button';
      superset.setAttribute('aria-pressed', String(joined));
      superset.title = joined
        ? t('Done round by round with the next exercise, then the rest')
        : t('Do this and the next exercise back to back, then rest');
      superset.onclick = () => {
        CoachPrescriptions.setGroupedWithNext(workoutDraft.exercises, exerciseIndex, !joined);
        renderWorkoutEditor({ exercise: exerciseIndex, control: 'group' });
      };
      superset.dataset.focus = `${exerciseIndex}:group`;
      sideRow.appendChild(superset);
    }
    card.appendChild(sideRow);

    const sided = showsSides(exercise);
    const kinded = showsKinds(exercise);
    const table = cookEl('table', 'grid sets');
    const header = cookEl('tr');
    // `side-col` is the class for an optional column, the side's or the
    // kind's: shown in the row where there is room, under it where not.
    // The effort column is RPE or RIR, as Connect says (effort.js); a typed
    // RIR is stored as 10 - RIR, so a template is RPE whatever the setting.
    const scale = CoachEffort.scale();
    const effort = CoachEffort.label(scale);
    ['Set', 'lb', 'Reps', effort, ...(sided ? ['Side'] : []), ...(kinded ? ['Type'] : []), '']
      .forEach((h) => header.appendChild(cookEl('th', h === 'Side' || h === 'Type' ? 'side-col' : null, h && t(h))));
    table.appendChild(header);

    exercise.sets.forEach((set, setIndex) => {
      const row = cookEl('tr');
      row.appendChild(cookEl('td', null, String(setIndex + 1)));

      [['weightLb', 'any', 'weight (lb)'], ['reps', '1', 'reps'], ['rpe', '0.5', effort]]
        .forEach(([field, step, name]) => {
        const cell = cookEl('td');
        const input = document.createElement('input');
        // The column header is not a field's name to a screen reader.
        input.setAttribute('aria-label', t('Set {n} {name}', { n: setIndex + 1, name: t(name) }));
        input.type = 'number';
        input.inputMode = 'decimal';
        input.step = step;
        input.className = 'cell';
        const isEffort = field === 'rpe';
        input.value = set[field] == null ? ''
          : isEffort ? CoachEffort.text(set[field], scale) : set[field];
        input.oninput = () => {
          const raw = input.value.trim();
          const typed = raw === '' ? null : parseFloat(raw);
          // Effort outside 0 to 10 is refused, like any number that isn't one.
          set[field] = typed == null ? null : isEffort ? CoachEffort.rpe(typed, scale) : typed;
          resummarise();
        };
        cell.appendChild(input);
        row.appendChild(cell);
      });

      // The side control sits in its own column where there is room for one,
      // and on a line of its own under the set at phone width, where a fifth
      // column would squeeze the numbers to nothing. Only one of the two is
      // ever displayed (style.css), so only one is ever in the tab order.
      const sideFor = () => {
        const control = sideControl(set, setIndex + 1, () =>
          renderWorkoutEditor({ exercise: exerciseIndex, control: `side${setIndex}` }));
        control.dataset.focus = `${exerciseIndex}:side${setIndex}`;
        return control;
      };
      if (sided) {
        const cell = cookEl('td', 'side-col');
        cell.appendChild(sideFor());
        row.appendChild(cell);
      }

      // The kind control, the same two ways. The first set has none: there
      // is no set before it to drop from or pause after.
      const hasKind = kinded && setIndex > 0;
      const kindFor = () => {
        const control = kindControl(set, setIndex + 1, () =>
          renderWorkoutEditor({ exercise: exerciseIndex, control: `kind${setIndex}` }));
        control.dataset.focus = `${exerciseIndex}:kind${setIndex}`;
        return control;
      };
      if (kinded) {
        const cell = cookEl('td', 'side-col');
        if (hasKind) cell.appendChild(kindFor());
        row.appendChild(cell);
      }

      const last = cookEl('td');
      const drop = cookEl('button', 'chip', '×');
      drop.onclick = () => {
        exercise.sets.splice(setIndex, 1);
        // A set that has just become the first loses its kind.
        CoachPrescriptions.normaliseExercise(exercise);
        renderWorkoutEditor();
      };
      last.appendChild(drop);
      row.appendChild(last);
      table.appendChild(row);

      if (sided || hasKind) {
        row.classList.add('has-side-sub');
        const sub = cookEl('tr', 'side-sub');
        sub.appendChild(cookEl('td'));
        const cell = cookEl('td');
        cell.colSpan = 4;
        const controls = cookEl('div', 'sub-controls');
        if (sided) controls.appendChild(sideFor());
        if (hasKind) controls.appendChild(kindFor());
        cell.appendChild(controls);
        sub.appendChild(cell);
        table.appendChild(sub);
      }
    });

    const scroll = cookEl('div', 'scroll-x');
    scroll.appendChild(table);
    card.appendChild(scroll);

    const addSet = cookEl('button', 'chip', t('Add set'));
    addSet.onclick = () => {
      // A new set copies the one above it. Prescriptions repeat far more often
      // than they vary, and a ramp is quicker to edit than to retype.
      const previous = exercise.sets[exercise.sets.length - 1];
      exercise.sets.push(previous ? { ...previous } : {
        weightLb: null, reps: null, rpe: null, durationSec: null, distanceM: null,
      });
      renderWorkoutEditor();
    };
    const actions = cookEl('div', 'chips');
    actions.appendChild(addSet);
    if (!sided) {
      const ask = cookEl('button', 'chip', t('Set a side'));
      ask.type = 'button';
      ask.title = t('Mark a set as left or right only');
      ask.onclick = () => {
        sidesAsked.add(exercise);
        renderWorkoutEditor({ exercise: exerciseIndex, control: 'side0' });
      };
      actions.appendChild(ask);
    }
    // Only from a second set: the first can never be a drop or rest-pause.
    if (!kinded && exercise.sets.length > 1) {
      const ask = cookEl('button', 'chip', t('Drop / rest-pause'));
      ask.type = 'button';
      ask.title = t('Mark a set as a drop set or rest-pause');
      ask.onclick = () => {
        kindsAsked.add(exercise);
        renderWorkoutEditor({ exercise: exerciseIndex, control: 'kind1' });
      };
      actions.appendChild(ask);
    }
    card.appendChild(actions);

    const note = document.createElement('input');
    note.type = 'text';
    note.placeholder = t('Note for this exercise (optional)');
    note.value = exercise.note || '';
    note.oninput = () => { exercise.note = note.value; };
    card.appendChild(note);

    wrap.appendChild(card);
  });

  // A tap re-renders the editor, which would drop keyboard focus onto the
  // page. Put it back on the control that was used, or its replacement.
  if (focusAfter) {
    const target = [...wrap.querySelectorAll(`[data-focus="${focusAfter.exercise}:${focusAfter.control}"]`)]
      .find((node) => node.offsetParent !== null);
    const button = target && (target.matches('button') ? target
      : target.querySelector('[aria-pressed="true"]') || target.querySelector('button'));
    if (button) button.focus({ preventScroll: true });
  }
}

/* ---------------- exercise picker ---------------- */

async function openExercisePicker() {
  const panel = $('#exercise-picker');
  panel.classList.remove('hidden');
  panel.scrollIntoView({ block: 'nearest' });
  $('#ex-query').value = '';
  $('#ex-results').innerHTML = '';
  $('#ex-results').appendChild(cookEl('p', 'muted', t('Loading the exercise library…')));

  await loadExerciseLibrary();
  renderExercisePicker();
  $('#ex-query').focus();
}

function renderExercisePicker() {
  const results = $('#ex-results');
  results.innerHTML = '';

  if (libraryError) {
    results.appendChild(cookEl('p', 'muted',
      t('Could not load the exercise library ({error}). You can still type '
      + 'an exercise name by hand.', { error: libraryError })));
    return;
  }

  chipRow($('#ex-filters'),
    [{ label: t('All'), v: '' }, ...EQUIPMENT_FILTERS.map((e) => ({ label: t(titleCase(e)), v: e }))],
    (i) => i.v === exerciseFilter,
    (i) => { exerciseFilter = i.v; renderExercisePicker(); });

  const hits = searchExercises($('#ex-query').value, exerciseFilter);
  if (!hits.length) {
    results.appendChild(cookEl('p', 'muted', t('Nothing matches that.')));
    return;
  }

  hits.forEach((hit) => {
    const row = cookEl('button', 'chip wide');
    row.textContent = `${hit.name} — ${hit.muscle}`
      + (hit.equipment ? `, ${hit.equipment}` : '');
    row.onclick = () => {
      const exercise = {
        name: hit.name,
        equipment: titleCase(hit.equipment),
        note: '',
        // One set to start, so there is something to edit rather than an
        // exercise with nothing under it.
        sets: [{ weightLb: null, reps: null, rpe: null, durationSec: null, distanceM: null }],
      };
      // Pre-ticked when the name reads unilateral, or as the coach last left
      // this lift. Absent when not, as it is stored and sent.
      if (eachSideDefault(exercise)) exercise.eachSide = true;
      workoutDraft.exercises.push(exercise);
      $('#exercise-picker').classList.add('hidden');
      renderWorkoutEditor();
    };
    results.appendChild(row);
  });
}

/* ---------------- the training week ---------------- */

function renderTrainPlan() {
  const select = $('#tplan-client');
  select.innerHTML = '';

  if (!clients.length) {
    $('#tplan-note').textContent =
      t('No clients yet. A plan is addressed to one person, so add a client first.');
    $('#tplan-days').innerHTML = '';
    $('#tplan-send-card').classList.add('hidden');
    return;
  }

  clients.forEach((client) => {
    const option = document.createElement('option');
    option.value = client.id;
    option.textContent = client.name;
    select.appendChild(option);
  });

  if (!trainClientId || !clients.some((c) => c.id === trainClientId)) {
    trainClientId = clients[0].id;
  }
  select.value = trainClientId;
  select.onchange = () => { trainClientId = select.value; renderTrain(); };

  $('#tplan-note').textContent = workouts.length
    ? t('One link carries this client’s meals and training together — sending from '
      + 'here or from Cook produces the same link.')
    : t('Build a workout first — the week is scheduled from them.');
  $('#tplan-send-card').classList.toggle('hidden', !workouts.length);

  // Paper, for the client who wants it printed: shown when this client has
  // something booked in the week on screen, a removed workout included.
  const week = cookWeek();
  $('#tplan-print').classList.toggle('hidden', !sessions.some(
    (k) => k.clientId === trainClientId && week.includes(k.date)));

  const wrap = $('#tplan-days');
  wrap.innerHTML = '';
  if (!workouts.length) return;

  cookWeek().forEach((day) => {
    const card = cookEl('div', 'card');
    const head = cookEl('div', 'statline');
    head.appendChild(cookEl('strong', null, dayWords(day)));

    const scheduled = sessions.filter(
      (k) => k.clientId === trainClientId && k.date === day);

    const add = cookEl('button', 'chip', scheduled.length ? t('Add another') : t('Add'));
    add.onclick = () => addScheduledSession(day);
    head.appendChild(add);
    card.appendChild(head);

    if (!scheduled.length) {
      card.appendChild(cookEl('p', 'muted', t('Rest.')));
    } else {
      scheduled.forEach((session) => {
        const workout = workoutById(session.workoutId);
        const row = cookEl('div', 'statline');
        row.appendChild(cookEl('span', null, session.workoutName));
        const remove = cookEl('button', 'chip', t('Remove'));
        remove.onclick = () => {
          sessions = sessions.filter((k) => k.id !== session.id);
          save(TRAIN_KEY.sessions, sessions);
          renderTrain();
        };
        row.appendChild(remove);
        card.appendChild(row);

        // A template deleted after being scheduled leaves the session behind.
        // Saying so beats sending a link with a session that carries nothing.
        if (!workout) {
          card.appendChild(cookEl('p', 'muted',
            t('This workout has been deleted — remove it or rebuild it before sending.')));
        } else {
          (workout.exercises || []).forEach((exercise) => {
            const line = cookEl('div', 'setline');
            line.appendChild(cookEl('b', null, exercise.name));
            line.appendChild(document.createTextNode(' — ' + exerciseSummary(exercise)));
            card.appendChild(line);
          });
        }
      });
    }

    wrap.appendChild(card);
  });

  updateTrainPlanSize();
}

function addScheduledSession(day) {
  const panel = $('#session-picker');
  $('#session-picker-title').textContent = dayWords(day);
  openPanel(panel, $('#session-picker-title'));

  const list = $('#session-picker-list');
  list.innerHTML = '';
  workouts.forEach((workout) => {
    const row = cookEl('button', 'chip wide');
    const setCount = (workout.exercises || []).reduce((sum, e) => sum + (e.sets || []).length, 0);
    // Always plural in English, as it always was; Spanish by its own rule.
    row.textContent = `${workout.name} — `
      + t('{exercises}, {sets}', {
        exercises: tn((workout.exercises || []).length, '{n} exercises', '{n} exercises'),
        sets: tn(setCount, '{n} sets', '{n} sets'),
      });
    row.onclick = () => {
      sessions.push({
        id: newId(),
        clientId: trainClientId,
        date: day,
        workoutId: workout.id,
        // Denormalised so the week still reads correctly after a rename.
        workoutName: workout.name,
      });
      save(TRAIN_KEY.sessions, sessions);
      panel.classList.add('hidden');
      panelOpener.delete(panel);
      renderTrain();
    };
    list.appendChild(row);
  });
}

async function updateTrainPlanSize() {
  const note = $('#tplan-size');
  const link = await encodePlan(trainClientId);
  if (!link) {
    note.textContent = t('Nothing planned for this client yet.');
    return;
  }
  const kb = link.length / 1024;
  note.textContent = `${planContents(trainClientId)} · `
    + (link.length > RISKY_LINK_LENGTH
      ? t('about {kb} KB of email. That is long enough that some mail apps will break it — send fewer days.',
        { kb: kb.toFixed(1) })
      : t('about {kb} KB of email.', { kb: kb.toFixed(1) }));
}

/* ---------------- train events ---------------- */

$('#workout-new').onclick = () => openWorkoutForm(null);
$('#w-cancel').onclick = closeWorkoutForm;
$('#w-add-exercise').onclick = openExercisePicker;
$('#ex-cancel').onclick = () => $('#exercise-picker').classList.add('hidden');
$('#ex-query').oninput = renderExercisePicker;
$('#session-picker-cancel').onclick = () => closePanel($('#session-picker'));

$('#w-save').onclick = () => {
  if (!workoutDraft) return;
  const name = $('#w-name').value.trim();
  if (!name) { alert(t('Give the workout a name so you can find it in the week.')); return; }
  if (!workoutDraft.exercises.length) {
    alert(t('Add at least one exercise.'));
    return;
  }
  workoutDraft.name = name;
  // Stored as the wire would read it: a group of one is not kept, and no
  // first set carries a kind. See prescriptions.js.
  CoachPrescriptions.normaliseWorkout(workoutDraft);

  const existing = workouts.findIndex((w) => w.id === workoutDraft.id);
  if (existing >= 0) workouts[existing] = workoutDraft;
  else workouts.push(workoutDraft);
  save(TRAIN_KEY.workouts, workouts);

  // Scheduled sessions carry the name for display, so a rename has to reach
  // the weeks this workout is already sitting in.
  sessions = sessions.map((k) =>
    (k.workoutId === workoutDraft.id ? { ...k, workoutName: name } : k));
  save(TRAIN_KEY.sessions, sessions);

  closeWorkoutForm();
};

$('#w-delete').onclick = () => {
  if (!workoutDraft) return;
  const scheduled = sessions.filter((k) => k.workoutId === workoutDraft.id).length;
  const warning = scheduled
    ? '\n\n' + tn(scheduled, 'It is scheduled {n} time; those days will be emptied too.',
      'It is scheduled {n} times; those days will be emptied too.')
    : '';
  if (!confirm(t('Delete "{name}"?', { name: workoutDraft.name }) + warning)) return;

  workouts = workouts.filter((w) => w.id !== workoutDraft.id);
  sessions = sessions.filter((k) => k.workoutId !== workoutDraft.id);
  save(TRAIN_KEY.workouts, workouts);
  save(TRAIN_KEY.sessions, sessions);
  closeWorkoutForm();
};

$('#tplan-copy').onclick = async () => {
  const link = await sendPlan(trainClientId);
  if (!link) { alert(t('Nothing planned for this client yet.')); return; }
  try {
    await navigator.clipboard.writeText(link);
    $('#tplan-copy').textContent = t('Copied');
    setTimeout(() => { $('#tplan-copy').textContent = t('Copy plan link'); }, 1500);
  } catch (e) {
    alert(t('Copying was blocked by the browser.'));
  }
};

$('#tplan-mail').onclick = async () => {
  const link = await sendPlan(trainClientId);
  if (!link) { alert(t('Nothing planned for this client yet.')); return; }
  mailPlan(trainClientId, link);
};

/* The week on screen, on paper: printout.js's lines in a container only print
 * shows, then the browser's own print dialog, which offers every printer and
 * Save as PDF. The document title is the file name that dialog suggests.
 *
 * Not a send: nothing is recorded, because a printout is not a plan the
 * client's app received. */
function printWeek(clientId) {
  const client = clients.find((c) => c.id === clientId);
  const week = cookWeek();
  const days = CoachPrintout.days(week, clientId, sessions, workouts, exerciseSummary);
  const clientName = client ? client.name : '';
  const lines = CoachPrintout.lines(clientName, week[0], settings.name, days,
    (key) => CoachPrintout.dayTitle(key, CoachI18n.dateLocale()));

  printPage((page) => lines.forEach((line) => page.appendChild(cookEl('p', 'print-' + line.style, line.text))),
    CoachPrintout.fileName(clientName, week[0]).replace(/\.pdf$/, ''));
}

/* Fills the container only print shows, prints, and empties it again. The
 * document title is the file name the dialog's Save as PDF suggests. */
function printPage(fill, documentTitle) {
  const page = $('#printout');
  page.innerHTML = '';
  fill(page);

  const title = document.title;
  const done = () => {
    document.body.classList.remove('printing');
    document.title = title;
    page.innerHTML = '';
  };
  window.addEventListener('afterprint', done, { once: true });
  document.title = documentTitle;
  document.body.classList.add('printing');
  window.print();
}

/* A recipe or a dough on paper: its Share text, line for line, as one block. */
function printText(title, text) {
  printPage((page) => page.appendChild(cookEl('pre', 'print-text', text)),
    String(title || '').replace(/[\/\\:?*"<>|]/g, '') || t('Recipe'));
}

$('#tplan-print').onclick = () => printWeek(trainClientId);

/* ---------------- ingredient lookup ----------------
 *
 * The data layer is foods.js, shared with the web build of LIFT so a coach
 * costing a recipe and a client logging one read identical numbers.
 *
 * Two sources: bundled USDA for ingredients, Open Food Facts for packaged
 * goods and barcodes. Ingredients is the default because that is what recipes
 * are written from.
 */

let ingredientSource = 'library';
/** Macros accumulated from looked-up ingredients, for the recipe being edited. */
let ingredientTally = null;

const emptyTally = () => ({
  calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, lines: 0,
  // Fiber is summed over the lines that recorded it, and fills the field only
  // when at least one did: Open Food Facts often has none, and a product that
  // states no fiber is not 0 g of it (LiftCore's NutritionFacts sum, where
  // nil + nil stays nil).
  fiberLines: 0,
  // Saturated fat, sugar and sodium, summed over the lines that recorded them
  // with a count, so the tally can tell a whole recipe from part of one.
  details: CoachNutrients.emptyTally(),
});

function renderIngredientSources() {
  chipRow($('#ing-source'),
    [{ label: t('Ingredients'), v: 'library' }, { label: t('Packaged & barcodes'), v: 'packaged' }],
    (i) => i.v === ingredientSource,
    (i) => {
      ingredientSource = i.v;
      renderIngredientSources();
      const query = $('#ing-query').value.trim();
      if (query) runIngredientSearch(query);
    });

  $('#ing-query').placeholder = ingredientSource === 'library'
    ? t('Chicken breast, oats, olive oil…')
    : t('Brand name, or a barcode');
}

async function runIngredientSearch(query) {
  const box = $('#ing-results');
  box.innerHTML = '';
  box.appendChild(cookEl('p', 'muted', t('Searching…')));

  if (ingredientSource === 'library') {
    await loadFoodLibrary();
    if (foodLibraryError) {
      box.innerHTML = '';
      box.appendChild(cookEl('p', 'muted',
        t('Could not load the ingredient database ({error}).', { error: foodLibraryError })));
      return;
    }
    showIngredientHits(searchFoodLibrary(query));
    return;
  }

  try {
    showIngredientHits(await searchPackagedFoods(query));
  } catch (e) {
    box.innerHTML = '';
    box.appendChild(cookEl('p', 'muted', t('Could not reach Open Food Facts ({error}).', { error: e.message })));
  }
}

function showIngredientHits(hits) {
  const box = $('#ing-results');
  box.innerHTML = '';
  if (!hits.length) {
    box.appendChild(cookEl('p', 'muted', t('Nothing found for that.')));
    return;
  }

  hits.slice(0, 12).forEach((hit) => {
    const card = cookEl('div', 'card');
    card.appendChild(cookEl('strong', null, hit.name));
    card.appendChild(cookEl('p', 'muted', hit.label));

    const row = cookEl('div', 'row');
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.inputMode = 'decimal';
    amount.min = '0';
    amount.value = hit.per === 'g' ? '100' : '1';
    amount.setAttribute('aria-label', hit.per === 'g' ? t('Grams') : t('Servings'));
    row.appendChild(amount);

    const add = cookEl('button', null, hit.per === 'g' ? t('Add grams') : t('Add servings'));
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
  CoachNutrients.addToTally(ingredientTally.details, contribution);
  ingredientTally.lines += 1;

  applyTally();
  $('#ing-results').innerHTML = '';
  $('#ing-query').value = '';
}

/* Writes the running total into the per-serving fields.
 *
 * Only fields the coach has not typed into are touched — a looked-up figure
 * should never quietly overwrite a number someone entered deliberately. */
function applyTally() {
  const note = $('#ing-tally');
  if (!ingredientTally || !ingredientTally.lines) {
    note.textContent = '';
    return;
  }

  const servings = parseFloat($('#r-servings').value) || 1;
  const perServing = {
    '#r-cal': ingredientTally.calories / servings,
    '#r-p': ingredientTally.proteinG / servings,
    '#r-c': ingredientTally.carbsG / servings,
    '#r-f': ingredientTally.fatG / servings,
    // Absent when no looked-up line recorded fiber: the field is left as it
    // is rather than given a 0 g nobody measured.
    ...(ingredientTally.fiberLines ? { '#r-fib': ingredientTally.fiberG / servings } : {}),
  };

  Object.entries(perServing).forEach(([selector, value]) => {
    const field = $(selector);
    if (field.dataset.typed === '1') return;
    field.value = Math.round(value);
  });

  // A detail is filled in only when every looked-up ingredient recorded it;
  // otherwise it is left blank, never a partial figure (nutrients.js).
  const details = CoachNutrients.tallyPerServing(ingredientTally.details, servings);
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([key, selector]) => {
    const field = $(selector);
    if (field.dataset.typed === '1') return;
    field.value = details[key] == null ? '' : details[key];
  });

  note.textContent = tn(ingredientTally.lines,
    '{n} looked-up ingredient · {total} kcal for the whole recipe, {each} a serving.',
    '{n} looked-up ingredients · {total} kcal for the whole recipe, {each} a serving.',
    { total: num(ingredientTally.calories), each: num(ingredientTally.calories / servings) });
}

$('#r-weight').addEventListener('input', renderRecipeWeightEach);
$('#r-servings').addEventListener('input', renderRecipeWeightEach);

['#r-cal', '#r-p', '#r-c', '#r-f', '#r-fib', '#r-sat', '#r-sugar', '#r-sodium'].forEach((selector) => {
  // A field the coach edits stops being ours to fill in.
  $(selector).addEventListener('input', (e) => { e.target.dataset.typed = '1'; });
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

/* Paste a recipe.
 *
 * The way in for a recipe found anywhere else, and it touches no network at
 * all: a browser may not fetch another site's page, so the address bar is no
 * use and the text is. A recipe website comes in by the bookmarklet instead
 * (see "Recipe links" below), which reads the page where it is already open.
 *
 * Only ingredients that convert to a weight get costed. Volume and vague units
 * are left alone and counted as unpriced, because pricing "2 tbsp olive oil"
 * means inventing a density, and the coach can see and fix a gap far more
 * easily than a plausible wrong number.
 *
 * parseCaption (recipe-import.js) only PROPOSES a split. Nothing is saved here
 * -- it fills the recipe form and the coach checks it, which is the whole
 * safety argument. The form's two textareas are already one-per-line, so the
 * editor the split lands in is the editor that already existed, and a wrong
 * split costs an edit rather than a number. parseIngredient still reads the
 * quantities on save, and still refuses to weigh a volume.
 */
$('#rp-open').onclick = () => {
  closePanel($('#rc-panel'));
  closePanel($('#bm-panel'));
  $('#rp-panel').classList.remove('hidden');
  $('#rp-note').textContent = '';
  $('#rp-text').focus();
};
$('#rp-cancel').onclick = () => $('#rp-panel').classList.add('hidden');

/* Import from a photo: up to four pictures, read on this device by the
 * vendored Tesseract.js in ocr/ (the kit's LiftPhotoText), their text joined
 * in the order they were picked and dropped into the paste box exactly as a
 * paste would be. Nothing else changes: the coach checks the text, taps Read
 * it, checks the split and saves. The pictures are held only while they are
 * read -- never stored, never in a backup, never sent. The reader's files
 * come from this site's own /coach/ocr/ and nowhere else, and only once a
 * picture has been picked; after that the service worker keeps them. */
LiftPhotoText.configure({ base: '/coach/ocr/' });
const PHOTO_READING = 'Reading the photo…';
const PHOTO_NOTHING = "Couldn't read any text in that photo. Try a clearer or closer one.";
const PHOTO_CHECK = 'Check the numbers. A photo can misread them.';

$('#rp-photo').onclick = () => $('#rp-photo-input').click();
$('#rp-photo-input').onchange = async () => {
  const input = $('#rp-photo-input');
  const files = [...(input.files || [])].slice(0, LiftPhotoText.MAX_PICTURES);
  // Reset now, so the same picture can be picked again; cancelling the
  // picker fires no change and leaves the box as it was.
  input.value = '';
  if (!files.length) return;

  closePanel($('#rc-panel'));
  closePanel($('#bm-panel'));
  $('#rp-panel').classList.remove('hidden');
  $('#rp-panel').scrollIntoView({ block: 'nearest' });
  const button = $('#rp-photo');
  const go = $('#rp-go');
  button.disabled = true;
  go.disabled = true;
  $('#rp-note').textContent = t(PHOTO_READING);
  let text = '';
  try {
    text = await LiftPhotoText.read(files);
  } catch (e) {
    text = '';
  } finally {
    button.disabled = false;
    go.disabled = false;
  }
  if (!text.trim()) {
    $('#rp-note').textContent = t(PHOTO_NOTHING);
    return;
  }
  $('#rp-text').value = text;
  $('#rp-note').textContent = t(PHOTO_CHECK);
  $('#rp-text').focus({ preventScroll: true });
};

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
  // every macro by a number nobody chose, so an unstated one stays at 1 and
  // says so below.
  $('#r-servings').value = parsed.servings || 1;

  const advice = {
    labelled: 'Split on the headings in the text — check it read them right.',
    inferred: 'The text labeled one section and this worked out the rest, so check the division.',
    unsorted: 'The text had no headings, so everything landed in Ingredients — cut any method steps out and paste them into Method.',
  }[parsed.split];

  $('#ing-tally').textContent = parsed.servings
    ? t(advice)
    : t(advice) + ' ' + t('The text did not say how many this serves; set it before sending.');
};

/* The recipe catalogue.
 *
 * 622 recipes that ship with the app, to browse and copy into the library --
 * a port of Coach iPhone's RecipeCatalogView. The rules (search, servings,
 * macros, what Add writes) are recipe-catalogue.js, which node tests; this is
 * the panel.
 *
 * `recipes.json` is 1 MB, so it is fetched from this app's own origin the
 * first time the catalogue is opened, never at page load, and the service
 * worker keeps it from then on. Nothing here asks any other host for
 * anything. Nothing is re-costed either: the catalogue's build already priced
 * what converts to a weight and wrote down what it could not.
 *
 * Add goes straight into the library, as it does on the iPhone, through the
 * same addLibraryRecipe the form's Save uses, with each ingredient line read
 * from its raw text by parseIngredient. A recipe whose source states no yield
 * carries whole-dish totals; the coach picks how many it serves (4 unless
 * they change it) and the per-serving figures are divided out at that point.
 */
let catalogue = null;
let catalogueLoading = null;
let catalogueError = null;
let catalogueOpen = null;   // the recipe the detail view shows
let catalogueTimer = null;

function loadCatalogue() {
  if (catalogue) return Promise.resolve(catalogue);
  if (!catalogueLoading) {
    catalogueLoading = fetch('recipes.json')
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then((raw) => {
        catalogue = CoachRecipeCatalogue.fromFile(raw);
        catalogueError = null;
        return catalogue;
      })
      .catch((e) => {
        // Cleared so opening it again tries again, once there is signal.
        catalogueError = e;
        catalogueLoading = null;
        throw e;
      });
  }
  return catalogueLoading;
}

$('#rc-open').onclick = () => {
  $('#rp-panel').classList.add('hidden');
  closePanel($('#bm-panel'));
  catalogueOpen = null;
  $('#rc-query').value = '';
  showCatalogueList();
  openPanel($('#rc-panel'), $('#rc-title'));
  renderCatalogueList();
  if (!catalogue) loadCatalogue().then(renderCatalogueList, renderCatalogueList);
};

$('#rc-done').onclick = () => closePanel($('#rc-panel'));

/* Debounced with a two-character floor, the iPhone's rule: one character
 * leaves the list as it was rather than flashing it empty. */
$('#rc-query').addEventListener('input', () => {
  clearTimeout(catalogueTimer);
  const trimmed = $('#rc-query').value.trim();
  if (trimmed.length === 1) return;
  catalogueTimer = setTimeout(renderCatalogueList, trimmed ? 200 : 0);
});

function showCatalogueList() {
  $('#rc-title').textContent = t('Recipe catalog');
  $('#rc-browse').classList.remove('hidden');
  $('#rc-detail').classList.add('hidden');
}

function renderCatalogueList() {
  const list = $('#rc-list');
  const note = $('#rc-note');
  list.innerHTML = '';
  note.textContent = '';

  if (!catalogue) {
    if (catalogueError) {
      note.textContent = t('The recipe catalog could not be opened. It is part of the '
        + 'app, so this is a connection that dropped before it was kept on this device '
        + '({error}).', { error: catalogueError.message });
      const retry = cookEl('button', 'ghost wide', t('Try again'));
      retry.onclick = () => {
        catalogueError = null;
        renderCatalogueList();
        loadCatalogue().then(renderCatalogueList, renderCatalogueList);
      };
      list.appendChild(retry);
    } else {
      note.textContent = t('Opening the catalog…');
    }
    return;
  }

  const trimmed = $('#rc-query').value.trim();
  const found = trimmed.length >= 2
    ? CoachRecipeCatalogue.search(catalogue, trimmed)
    : CoachRecipeCatalogue.browse(catalogue);
  if (!found.length && trimmed.length >= 2) note.textContent = t('Nothing matches that.');

  found.forEach((r) => {
    const row = cookEl('button', 'chip wide');
    row.appendChild(cookEl('span', null, r.name));
    row.appendChild(document.createElement('br'));
    row.appendChild(cookEl('span', 'muted small', CoachRecipeCatalogue.rowLine(r)));
    row.onclick = () => openCatalogueRecipe(r);
    list.appendChild(row);
  });

  // CC BY-SA requires the credit be given, so it sits on the screen that
  // shows the data rather than in a settings page.
  const credits = $('#rc-credits');
  credits.innerHTML = '';
  credits.appendChild(cookEl('strong', 'cardtitle', t('Credits')));
  CoachRecipeCatalogue.credits(catalogue).forEach((line) => {
    credits.appendChild(cookEl('p', 'muted small', line));
  });
}

function openCatalogueRecipe(r) {
  catalogueOpen = r;
  $('#rc-title').textContent = t('Add recipe');
  $('#rc-browse').classList.add('hidden');
  $('#rc-detail').classList.remove('hidden');
  renderCatalogueRecipe(CoachRecipeCatalogue.DEFAULT_SERVINGS);
  $('#rc-panel').scrollIntoView({ block: 'start' });
  $('#rc-title').focus({ preventScroll: true });
}

/* The detail, rebuilt whole except while the coach is typing a serving count,
 * which only redraws the macro line so the field keeps its focus. */
function renderCatalogueRecipe(picked) {
  const r = catalogueOpen;
  const C = CoachRecipeCatalogue;
  const wrap = $('#rc-recipe');
  wrap.innerHTML = '';

  wrap.appendChild(cookEl('p', null, r.name));
  if (r.summary) wrap.appendChild(cookEl('p', 'muted small', r.summary));

  if (C.showsServingsStepper(r)) {
    // No yield in the source. With totals, the count divides every macro, so
    // it is asked for here and never guessed; without macros it still scales
    // the shopping list, so it is asked for all the same.
    wrap.appendChild(cookEl('label', null, t('Servings'))).setAttribute('for', 'rc-servings');
    const input = cookEl('input');
    input.type = 'number';
    input.id = 'rc-servings';
    input.inputMode = 'numeric';
    input.min = String(C.MIN_SERVINGS);
    input.max = String(C.MAX_SERVINGS);
    input.step = '1';
    input.value = String(picked);
    input.oninput = () => renderCatalogueMacros(input.value);
    input.onchange = () => { input.value = String(C.clampServings(input.value)); renderCatalogueMacros(input.value); };
    wrap.appendChild(input);
    wrap.appendChild(cookEl('p', 'muted small', C.needsServings(r)
      ? t('This book states no yield, so the macros are for the whole dish. Set how many it serves before sending it to anyone.')
      : t('This book states no yield. Set how many it serves before sending it to anyone.')));
  } else {
    wrap.appendChild(cookEl('p', null, servingsText(r.servings)));
  }

  wrap.appendChild(cookEl('label', null, t('Ingredients ({n})', { n: r.ingredients.length })));
  r.ingredients.forEach((line) => {
    const parsed = parseIngredient(line);
    const row = cookEl('div', 'result');
    row.appendChild(cookEl('span', null, ingredientDisplayText(parsed)));
    if (parsed.qty == null) row.appendChild(cookEl('span', 'muted small', t('as written')));
    wrap.appendChild(row);
  });

  if (r.steps.length) {
    wrap.appendChild(cookEl('label', null, t('Method ({n})', { n: r.steps.length })));
    const ol = cookEl('ol', 'steps small');
    r.steps.forEach((step) => ol.appendChild(cookEl('li', null, step)));
    wrap.appendChild(ol);
  }

  wrap.appendChild(cookEl('label', null, t('Macros')));
  wrap.appendChild(cookEl('p', null)).id = 'rc-macros';
  wrap.appendChild(cookEl('p', 'muted small')).id = 'rc-macros-basis';
  if (r.nutritionNote) wrap.appendChild(cookEl('p', 'muted small', r.nutritionNote));

  wrap.appendChild(cookEl('label', null, t('Source')));
  wrap.appendChild(cookEl('p', 'muted small', r.attribution));
  wrap.appendChild(cookEl('p', 'muted small', r.license));

  renderCatalogueMacros(picked);
}

function renderCatalogueMacros(picked) {
  const r = catalogueOpen;
  const C = CoachRecipeCatalogue;
  const count = C.servingsFor(r, picked);
  const line = C.macroLine(C.nutrition(r, count));
  const macros = $('#rc-macros');
  const basis = $('#rc-macros-basis');
  macros.textContent = line || t('None.');
  macros.className = line ? '' : 'muted small';
  basis.textContent = !line ? ''
    : (C.needsServings(r) ? t('Per serving at {servings}.', { servings: servingsText(count) })
      : t('Per serving, as published.'));
}

/* parseIngredient's reading of a line, printed: "200 g Spaghetti", a count
 * bare ("3 Egg yolks"), and the line as written when it read no quantity.
 * LiftCore's RecipeIngredient.displayText. */
function ingredientDisplayText(parsed) {
  if (!parsed.item) return parsed.rawText;
  if (parsed.qty != null && !isFinite(parsed.qty)) return parsed.rawText;
  const amount = [parsed.qty != null ? trimNum(parsed.qty) : null,
    parsed.unit && parsed.unit !== COUNT_UNIT ? parsed.unit : null]
    .filter(Boolean).join(' ');
  return amount ? `${amount} ${parsed.item}` : parsed.item;
}

$('#rc-back').onclick = () => {
  catalogueOpen = null;
  showCatalogueList();
  $('#rc-title').focus({ preventScroll: true });
};

$('#rc-add').onclick = () => {
  const r = catalogueOpen;
  if (!r) return;
  const input = $('#rc-servings');
  const picked = input ? input.value : CoachRecipeCatalogue.DEFAULT_SERVINGS;
  addLibraryRecipe(CoachRecipeCatalogue.libraryRecipe(r, picked, parseIngredient));
  catalogueOpen = null;
  closePanel($('#rc-panel'));
  renderCook();
};

/* Recipe links: what the "Send to Coach" bookmarklet opens.
 *
 * The bookmarklet runs on a recipe page the coach already has open and comes
 * here with the page's address and its schema.org JSON-LD in the fragment
 * (`#r1…`, recipe-link.js). Coach never requests the page. The fragment is
 * stripped before this runs, by the same clearFragment a log link goes
 * through, so a reload or a shared address never brings the recipe back.
 *
 * Coach web has no JSON-LD review of its own, so the link fills the recipe
 * form, as Paste a recipe does, and nothing is saved until Save. The page's
 * yield is the only source of servings; its nutrition fills the macros and
 * counts as typed, so a looked-up ingredient never writes over it; and its
 * address, author and published text are added to the recipe on Save.
 *
 * Declared at the end with the rest of Cook, though the boot code above calls
 * it: the first thing it does is await, so nothing below is read before the
 * whole script has run. */
async function consumeRecipeLink(text) {
  const supported = typeof DecompressionStream !== 'undefined';
  const decoded = await (supported ? CoachRecipeLink.decodeRecipeLink(text) : null);
  if (!supported) {
    showRecipeLinkError(t('This browser is too old to open recipe links. Safari 16.4, '
      + 'Chrome 103 or anything newer will work.'));
    return;
  }
  if (!decoded) {
    showRecipeLinkError(t('That recipe link could not be read, so nothing was added. '
      + 'Open the recipe page and tap Send to Coach again.'));
    return;
  }
  const found = CoachRecipeLink.recipeFrom(decoded, recipeFromJsonLdPayload);
  if (!found) {
    showRecipeLinkError(t('That page has no recipe Coach can read. Copy the recipe '
      + 'text and use Paste a recipe instead.'));
    return;
  }
  openImportedRecipe(CoachRecipeLink.formFill(found));
}

function showRecipeCook() {
  setCookSection('recipes');
  showTab('cook');
  ['#rp-panel', '#rc-panel', '#bm-panel', '#rl-error'].forEach((id) => $(id).classList.add('hidden'));
}

/* Says so and fills nothing. A recipe the coach had open in the form is left
 * as it was. */
function showRecipeLinkError(message) {
  showRecipeCook();
  $('#rl-error-text').textContent = message;
  $('#rl-error').classList.remove('hidden');
  $('#rl-error').scrollIntoView({ block: 'nearest' });
  $('#rl-error-ok').focus({ preventScroll: true });
}

$('#rl-error-ok').onclick = () => $('#rl-error').classList.add('hidden');

function openImportedRecipe(fill) {
  showRecipeCook();
  openRecipeForm(null);
  recipeImport = { source: fill.source, nutrition: fill.nutritionPerServing };

  $('#r-name').value = fill.name;
  $('#r-ingredients').value = fill.ingredientLines.join('\n');
  $('#r-steps').value = fill.steps.join('\n');
  // Only the page's own yield. An unstated one stays at 1 and says so below,
  // the rule Paste a recipe follows: a guessed yield divides every macro by a
  // number nobody chose.
  $('#r-servings').value = fill.servings || 1;

  // The page's nutrition wins: shown, and counted as typed so the ingredient
  // lookup never writes over it. Blank stays blank where the page gave none.
  const n = fill.nutritionPerServing;
  if (CoachRecipeNutrition.hasMacros(n)) {
    [['#r-cal', n.calories], ['#r-p', n.proteinG], ['#r-c', n.carbsG], ['#r-f', n.fatG]]
      .forEach(([selector, value]) => {
        showStoredMacro(selector, value);
        $(selector).dataset.typed = '1';
      });
  }
  // Fiber only when the page stated it -- a stated 0 g included -- so an
  // unstated one stays blank and saves as unknown.
  const fiber = CoachRecipeNutrition.storedFiber(n);
  if (fiber != null) {
    showStoredMacro('#r-fib', fiber);
    $('#r-fib').dataset.typed = '1';
  }
  const known = CoachNutrients.details(n);
  Object.entries(RECIPE_DETAIL_INPUTS).forEach(([key, selector]) => {
    if (known[key] == null) return;
    $(selector).value = known[key];
    $(selector).dataset.typed = '1';
  });
  renderRecipeWeightEach();
  // The editor's line for an imported estimate, without the page's JSON
  // under it; that is kept on the recipe for whoever reopens it.
  renderRecipeEstimated(n ? { nutritionPerServing: n } : null);

  const said = [t('From {host}. Check it, then Save.', { host: new URL(fill.source.sourceUrl).host })];
  if (!fill.servings) said.push(t('The page did not say how many this serves; set it before saving.'));
  $('#ing-tally').textContent = said.join(' ');
}

/* "Send recipes from your browser": the bookmarklet itself, to drag or copy.
 *
 * bookmarklets.json is dugcanlift-kit's, byte for byte and pinned by
 * recipe-link.test.mjs; this shows its `coachWeb` entry and never builds one.
 * It is fetched from this app's own origin, and the service worker keeps it. */
let bookmarkletCode = null;

function loadBookmarklet() {
  if (bookmarkletCode) return Promise.resolve(bookmarkletCode);
  return fetch('bookmarklets.json')
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((doc) => {
      if (typeof doc.coachWeb !== 'string' || !doc.coachWeb.startsWith('javascript:')) {
        throw new Error('no Coach bookmarklet in the file');
      }
      bookmarkletCode = doc.coachWeb;
      return bookmarkletCode;
    });
}

const BM_NOTE = 'On a computer, drag it to your bookmarks bar.';

$('#bm-open').onclick = () => {
  closePanel($('#rc-panel'));
  $('#rp-panel').classList.add('hidden');
  $('#bm-note').textContent = t(BM_NOTE);
  $('#bm-code').classList.add('hidden');
  openPanel($('#bm-panel'), $('#bm-title'));
  loadBookmarklet().then((code) => {
    $('#bm-link').href = code;
    $('#bm-code').value = code;
    $('#bm-copy').disabled = false;
  }, (error) => {
    $('#bm-note').textContent = t('The bookmark could not be loaded. Reload Coach '
      + 'and try again ({error}).', { error: error.message });
  });
};

$('#bm-done').onclick = () => closePanel($('#bm-panel'));

// Tapped here it would only read this page, which holds no recipe.
$('#bm-link').onclick = (event) => {
  event.preventDefault();
  $('#bm-note').textContent = t('Drag it to your bookmarks bar, or tap Copy and save it '
    + 'as a bookmark. It works on a recipe page, not here.');
};

$('#bm-copy').onclick = async () => {
  if (!bookmarkletCode) return;
  try {
    await navigator.clipboard.writeText(bookmarkletCode);
    $('#bm-code').classList.add('hidden');
    $('#bm-note').textContent = t(BM_NOTE);
    $('#bm-copy').textContent = t('Copied');
    setTimeout(() => { $('#bm-copy').textContent = t('Copy'); }, 1500);
  } catch (e) {
    $('#bm-code').classList.remove('hidden');
    $('#bm-code').select();
    $('#bm-note').textContent = t('Copying was blocked. Select all of the text below and copy it.');
  }
};
