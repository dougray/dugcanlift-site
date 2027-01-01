// For tests that run slices of app.js: the page's `t` and `tn` (i18n.js),
// pinned to English, on the global scope those slices read. Tests run in
// English; this changes no expectation. Not a test file itself and not
// shipped (sw.js does not list it).
import { readFileSync } from 'node:fs';

const win = {};
new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(win, win);
win.CoachI18n.use('en');
globalThis.CoachI18n = win.CoachI18n;
globalThis.t = win.t;
globalThis.tn = win.tn;
