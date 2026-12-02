/* Health+ : readiness, sleep and activity scores from the Galaxy Fit3 (via Health Connect), plus water tracking.
   Vanilla JS, no build step. State lives in localStorage under "hydrateplus.v1". */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ config */
  const KEY = 'hydrateplus.v1';
  const VERSION = '2.0';
  const TYPES = {
    water: { n: 'Water', i: '💧', e: false },
    ors: { n: 'ORS', i: '⚡', e: true },
    soup: { n: 'Soup', i: '🥣', e: true },
    laban: { n: 'Laban', i: '🥛', e: true },
    tea: { n: 'Tea / coffee', i: '🍵', e: false }
  };
  const DROP = 'M0,-46 C0,-46 -30,-8 -30,16 C-30,34 -17,46 0,46 C17,46 30,34 30,16 C30,-8 0,-46 0,-46 Z';
  const PLUS = 'M0,-9 V9 M-9,0 H9';
  const NOTE_BODIES = [
    'Time for a glass of water.',
    'Sip up: about 250 ml keeps you on pace.',
    'Water break. Take a few good sips.',
    'Top up your bottle and drink some.',
    'Small sips add up. Drink some water now.',
    'Add an electrolyte drink, soup or laban if you have not yet.',
    'Keep going, your next glass is due.',
    'Hydration check: how much have you had?'
  ];
  const ID_BASE = 1000, ID_MAX = 1999, ID_TEST = 999;

  /* ------------------------------------------------------------------- state */
  const DEFAULTS = () => ({
    v: 1,
    goal: 3500,
    bonus: 500,
    presets: [150, 250, 330, 500],
    elec: 750,
    widgetMl: 250,
    health: { stepGoal: 8000, exMinWeek: 300, sleepH: 7.5, bedtime: '23:00', age: null, sex: '' },
    hcache: null,
    journal: {},
    customTags: [],
    dash: null,
    intelFb: {},
    intelVote: {},
    theme: 'auto',
    type: 'water',
    days: {},
    rem: { on: false, start: '07:30', end: '21:30', every: 90, actions: true }
  });

  function sanitize(o) {
    const d = DEFAULTS();
    if (!o || typeof o !== 'object') o = {};
    if (Number.isFinite(o.goal) && o.goal >= 500 && o.goal <= 8000) d.goal = Math.round(o.goal);
    if ([0, 250, 500, 750, 1000].includes(o.bonus)) d.bonus = o.bonus;
    if (Array.isArray(o.presets) && o.presets.length === 4 && o.presets.every(n => Number.isFinite(n) && n >= 25 && n <= 2000)) d.presets = o.presets.map(Math.round);
    if (Number.isFinite(o.elec) && o.elec >= 0 && o.elec <= 4000) d.elec = Math.round(o.elec);
    if (Number.isFinite(o.widgetMl) && o.widgetMl >= 25 && o.widgetMl <= 2000) d.widgetMl = Math.round(o.widgetMl);
    if (o.health && typeof o.health === 'object') {
      const h = o.health, dh = d.health;
      if (Number.isFinite(h.stepGoal) && h.stepGoal >= 1000 && h.stepGoal <= 50000) dh.stepGoal = Math.round(h.stepGoal);
      if (Number.isFinite(h.exMinWeek) && h.exMinWeek >= 30 && h.exMinWeek <= 2000) dh.exMinWeek = Math.round(h.exMinWeek);
      if (Number.isFinite(h.sleepH) && h.sleepH >= 4 && h.sleepH <= 12) dh.sleepH = Math.round(h.sleepH * 2) / 2;
      if (/^\d{2}:\d{2}$/.test(h.bedtime)) dh.bedtime = h.bedtime;
      if (Number.isFinite(h.age) && h.age >= 13 && h.age <= 100) dh.age = Math.round(h.age);
      if (h.sex === 'm' || h.sex === 'f') dh.sex = h.sex;
    }
    if (o.hcache && Array.isArray(o.hcache.days)) {
      const keys = ['steps', 'distanceM', 'kcal', 'exMin', 'sleepMin', 'mainSleepMin', 'napMin', 'inBedMin', 'sleepStartMs', 'sleepEndMs', 'lightMin', 'deepMin', 'remMin', 'awakeMin', 'awakeCount', 'latencyMin',
        'hrCount', 'hrAvg', 'hrMin', 'hrMax', 'restHr', 'sleepHrAvg', 'sleepHrLow', 'sleepHrLowMs', 'spo2Count', 'spo2Avg', 'spo2Min', 'hrv'];
      const fin = Number.isFinite;
      const numArr = (a, n) => Array.isArray(a) && a.length === n && a.every(fin);
      d.hcache = {
        at: fin(o.hcache.at) ? o.hcache.at : 0,
        latestMs: fin(o.hcache.latestMs) ? o.hcache.latestMs : 0,
        missing: Array.isArray(o.hcache.missing) ? o.hcache.missing.filter(x => typeof x === 'string') : [],
        days: o.hcache.days.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).map(x => {
          const y = { date: x.date };
          keys.forEach(k => { if (fin(x[k])) y[k] = x[k]; });
          if (x.stagesOk === true) y.stagesOk = true;
          if (numArr(x.stepsHourly, 24)) y.stepsHourly = x.stepsHourly.slice();
          if (Array.isArray(x.stages) && x.stages.length <= 400 && x.stages.every(a => numArr(a, 3))) y.stages = x.stages.map(a => a.slice());
          if (Array.isArray(x.hrHourly) && x.hrHourly.length === 24 && x.hrHourly.every(a => a === null || numArr(a, 3))) y.hrHourly = x.hrHourly.map(a => (a ? a.slice() : null));
          if (Array.isArray(x.sleepHr) && x.sleepHr.length <= 120 && x.sleepHr.every(v => v === null || fin(v))) y.sleepHr = x.sleepHr.slice();
          return y;
        }),
        workouts: (Array.isArray(o.hcache.workouts) ? o.hcache.workouts : []).filter(w => w && fin(w.startMs) && fin(w.endMs) && w.endMs > w.startMs).slice(-400).map(w => {
          const y = { startMs: w.startMs, endMs: w.endMs, type: typeof w.type === 'string' ? w.type.slice(0, 40) : 'Workout' };
          if (typeof w.title === 'string' && w.title) y.title = w.title.slice(0, 60);
          if (fin(w.hrAvg)) y.hrAvg = w.hrAvg;
          if (fin(w.hrMax)) y.hrMax = w.hrMax;
          return y;
        }),
        vo2: (Array.isArray(o.hcache.vo2) ? o.hcache.vo2 : []).filter(v => numArr(v, 2)).slice(-200).map(v => v.slice())
      };
    }
    if (o.journal && typeof o.journal === 'object') {
      Object.keys(o.journal).forEach(k => {
        const j = o.journal[k];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !j || typeof j !== 'object') return;
        const tags = Array.isArray(j.tags) ? j.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 24)).slice(0, 30) : [];
        const note = typeof j.note === 'string' ? j.note.slice(0, 1000) : '';
        if (tags.length || note) d.journal[k] = { tags, note };
      });
    }
    if (Array.isArray(o.dash)) d.dash = o.dash.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id === 'insight' ? 'intel' : x.id, on: x.on !== false }));
    if (o.intelFb && typeof o.intelFb === 'object') Object.keys(o.intelFb).forEach(k => { const v = o.intelFb[k]; if (/^[a-zA-Z]{2,20}$/.test(k) && v && typeof v === 'object') d.intelFb[k] = { up: Number.isFinite(v.up) ? Math.max(0, Math.round(v.up)) : 0, down: Number.isFinite(v.down) ? Math.max(0, Math.round(v.down)) : 0 }; });
    if (o.intelVote && typeof o.intelVote === 'object') Object.keys(o.intelVote).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(-60).forEach(k => { const v = o.intelVote[k]; if (v && (v.v === 'up' || v.v === 'down') && typeof v.id === 'string') d.intelVote[k] = { v: v.v, id: v.id.slice(0, 20) }; });
    if (Array.isArray(o.customTags)) d.customTags = o.customTags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 24)).slice(0, 40);
    if (['auto', 'light', 'dark'].includes(o.theme)) d.theme = o.theme;
    if (TYPES[o.type]) d.type = o.type;
    if (o.days && typeof o.days === 'object') {
      Object.keys(o.days).forEach(k => {
        const x = o.days[k];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !x || !Array.isArray(x.e)) return;
        d.days[k] = {
          e: x.e.filter(en => en && Number.isFinite(en.ml) && en.ml > 0 && Number.isFinite(en.t))
            .map(en => ({ id: String(en.id || (en.t + '' + en.ml)), t: en.t, ml: Math.round(en.ml), ty: TYPES[en.ty] ? en.ty : 'water' })),
          w: !!x.w, h: !!x.h, g: Number.isFinite(x.g) ? x.g : d.goal
        };
      });
    }
    if (o.rem && typeof o.rem === 'object') {
      const r = o.rem;
      d.rem.on = !!r.on;
      if (/^\d{2}:\d{2}$/.test(r.start)) d.rem.start = r.start;
      if (/^\d{2}:\d{2}$/.test(r.end)) d.rem.end = r.end;
      if ([45, 60, 90, 120, 150, 180].includes(r.every)) d.rem.every = r.every;
      d.rem.actions = r.actions !== false;
    }
    {
      const known = ['rings', 'intel', 'stats', 'sleepsum', 'hr', 'activity', 'water', 'week', 'workout', 'bedtime', 'tags'];
      const defOn = { workout: false, bedtime: false };
      const seen = {};
      const list = (d.dash || []).filter(x => known.includes(x.id) && !seen[x.id] && (seen[x.id] = true));
      known.forEach(id => { if (!seen[id]) list.push({ id, on: defOn[id] !== false }); });
      d.dash = list;
    }
    return d;
  }

  let S;
  function load() {
    try { const r = localStorage.getItem(KEY); if (r) return sanitize(JSON.parse(r)); } catch (e) { /* ignore */ }
    return sanitize({});
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } queueWidget(); }
  S = load();

  const ui = { tab: 'home', sweep: true, sel: { ready: 0, sleep: 0, act: 0, journal: 0 }, trend: { m: 'ready', n: 30 }, range: 7, sheet: null, perm: 'unknown', exact: 'unknown', armed: null, hc: { status: 'unknown', granted: false, loading: false, error: null } };
  let lastPct = 0;

  /* ----------------------------------------------------------------- helpers */
  const $ = s => document.querySelector(s);
  const pad = n => String(n).padStart(2, '0');
  const dkey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => dkey();
  const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dkey(d); };
  const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const fromMin = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  const fmtMin = m => new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fmtTs = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fmtMl = n => Math.round(n).toLocaleString('en-US');
  const fmtL = ml => String(Math.round(ml / 10) / 100);
  const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  const nativeLN = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) || null;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => { try { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; } };
  const HINT_KEY = 'hydrateplus.installhint';
  function hintDismissed() { try { return localStorage.getItem(HINT_KEY) === '1'; } catch (e) { return false; } }
  function dismissHint() { try { localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* ignore */ } }
  const isNative = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' ? window.Capacitor.isNativePlatform() : nativeLN());

  /* -------------------------------------------------------------- day model */
  function day(k, create) {
    let d = S.days[k];
    if (!d && create) d = S.days[k] = { e: [], w: false, h: false, g: S.goal };
    return d;
  }
  const dayTotal = d => (d ? d.e.reduce((a, x) => a + x.ml, 0) : 0);
  const dayElec = d => (d ? d.e.reduce((a, x) => a + (TYPES[x.ty] && TYPES[x.ty].e ? x.ml : 0), 0) : 0);
  function dayGoal(k) {
    const d = S.days[k];
    const base = (k === today() || !d || !d.g) ? S.goal : d.g;
    return base + (d && d.w ? S.bonus : 0) + (d && d.h ? S.bonus : 0);
  }
  const met = k => { const d = S.days[k]; return !!d && dayTotal(d) >= dayGoal(k); };
  function streak() {
    let k = today(), n = 0;
    if (!met(k)) k = addDays(k, -1);
    while (met(k)) { n++; k = addDays(k, -1); }
    return n;
  }
  function addEntry(ml, ty, o) {
    o = o || {};
    ml = Math.round(ml);
    if (!(ml > 0 && ml <= 3000)) return null;
    const k = o.k || today();
    const d = day(k, true);
    const before = dayTotal(d);
    const en = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: o.t || Date.now(), ml, ty: TYPES[ty] ? ty : 'water' };
    d.e.push(en);
    d.e.sort((a, b) => a.t - b.t);
    save();
    return { en, k, crossed: k === today() && before < dayGoal(k) && dayTotal(d) >= dayGoal(k) };
  }
  function removeEntry(k, id) {
    const d = S.days[k];
    if (!d) return null;
    const i = d.e.findIndex(x => x.id === id);
    if (i < 0) return null;
    const en = d.e.splice(i, 1)[0];
    save();
    return en;
  }
  function restoreEntry(k, en) {
    const d = day(k, true);
    d.e.push(en);
    d.e.sort((a, b) => a.t - b.t);
    save();
  }

  /* ------------------------------------------------------------------ pace */
  function pace() {
    const k = today(), total = dayTotal(S.days[k]), goal = dayGoal(k);
    if (total >= goal) return { cls: '', txt: 'Goal reached. Well done' };
    const s = toMin(S.rem.start), e = toMin(S.rem.end), m = nowMin();
    if (e <= s) return { cls: 'info', txt: fmtMl(goal - total) + ' ml to go' };
    if (m < s) return { cls: 'info', txt: 'Day starts at ' + fmtMin(s) };
    if (m >= e) return { cls: 'warn', txt: fmtMl(goal - total) + ' ml short of today\'s goal' };
    const exp = goal * Math.min(1, (m - s) / (e - s));
    const gap = exp - total;
    if (gap <= goal * 0.06) return { cls: '', txt: 'On track' };
    return { cls: 'warn', txt: 'Behind by about ' + fmtMl(Math.round(gap / 50) * 50) + ' ml' };
  }

  function tip() {
    const k = today(), d = S.days[k], total = dayTotal(d), goal = dayGoal(k);
    const recent = d ? d.e.filter(x => Date.now() - x.t < 45 * 60000).reduce((a, x) => a + x.ml, 0) : 0;
    if (recent >= 750) return { c: 'warn', i: '🫗', t: 'Spread it out', p: 'Large amounts at once can feel heavy or bubbly. Take smaller sips through the next hour.' };
    const m = nowMin(), e = toMin(S.rem.end);
    if (total < goal && e - m <= 90 && e - m > -120 && goal - total > 750) return { c: 'warn', i: '🌙', t: 'Late in the day', p: 'You still have a way to go. Sip steadily and avoid drinking it all at bedtime.' };
    if (S.elec > 0 && dayElec(d) < S.elec && m >= 12 * 60 && total > 0) return { c: '', i: '⚡', t: 'Electrolytes', p: 'Add some ORS, soup or laban today to balance the plain water.' };
    return null;
  }

  /* ---------------------------------------------------------------- visuals */
  function waveD(amp) {
    let d = 'M-80,0';
    for (let i = 0; i < 4; i++) d += ' q10,' + (-amp) + ' 20,0 t20,0';
    return d + ' L80,120 L-80,120 Z';
  }
  const levelY = p => 46 - 92 * Math.max(0, Math.min(1, p));

  function logoSvg() {
    return '<svg viewBox="0 0 100 100" aria-hidden="true"><defs>' +
      '<linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5A25D8"/><stop offset=".6" stop-color="#B02FD0"/><stop offset="1" stop-color="#FF3D7F"/></linearGradient></defs>' +
      '<rect width="100" height="100" fill="url(#lg1)"/>' +
      '<path d="M50 80C26 64 16 51 16 38a16 16 0 0 1 34-7 16 16 0 0 1 34 7c0 13-10 26-34 42Z" fill="#fff"/>' +
      '<path d="M50 38v20M40 48h20" stroke="#6A2BE6" stroke-width="7" stroke-linecap="round"/></svg>';
  }

  function heroSvg(pct) {
    return '<svg class="drop" viewBox="-36 -52 72 104" role="img" aria-label="' + Math.round(pct * 100) + ' percent of today\'s goal">' +
      '<defs><clipPath id="dclip"><path d="' + DROP + '"/></clipPath>' +
      '<linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--water-a)"/><stop offset="1" style="stop-color:var(--water-b)"/></linearGradient></defs>' +
      '<path class="shell" d="' + DROP + '"/>' +
      '<g clip-path="url(#dclip)"><g class="water" style="transform:translateY(' + levelY(lastPct) + 'px)">' +
      '<path class="wv2" d="' + waveD(2.6) + '" fill="url(#wg)" opacity=".45"/>' +
      '<path class="wv1" d="' + waveD(2.2) + '" fill="url(#wg)"/></g></g>' +
      '<path d="M-17,4 C-21,13 -20,22 -14,29" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.2" stroke-linecap="round"/>' +
      '</svg>';
  }

  const ICONS = {
    home: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    ready: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
    sleep: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    act: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    more: '<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>',
    today: '<path d="M12 3C12 3 5 11 5 15a7 7 0 0 0 14 0C19 11 12 3 12 3Z"/>',
    history: '<path d="M5 20v-6M12 20V6M19 20v-9"/>',
    trends: '<path d="M3 17l5-5 4 3 8-8M15 7h5v5"/>',
    journal: '<path d="M6 3h11a2 2 0 0 1 2 2v16l-3-2-3 2-3-2-3 2V5a2 2 0 0 1 1-2ZM9 8h6M9 12h6"/>',
    workouts: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    remind: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M13 4.5v5M7 14.5v5"/>'
  };

  /* ------------------------------------------------------------------ views */
  function installBanner() {
    if (isNative() || isStandalone() || hintDismissed()) return '';
    return '<div class="tip"><span class="ic">📲</span><p><b>Install Health+</b>' + (isIOS() ? 'Add it to your home screen to use it like an app and keep your data.' : 'Install it to open it like an app, even offline.') +
      '<br><button class="btn sm" data-act="install-help">Show me how</button></p><button class="dismiss" data-act="install-dismiss" aria-label="Dismiss">×</button></div>';
  }

  function vToday() {
    const k = today(), d = S.days[k], total = dayTotal(d), goal = dayGoal(k), pct = Math.min(1, total / goal);
    const p = pace(), t = tip(), st = streak();
    const log = d ? d.e.slice().reverse() : [];
    const elec = dayElec(d);
    return '<div class="scope-water"><div class="top"><div class="brand"><div><h1>Hydration</h1><small>' +
      new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '</small></div></div>' +
      '<span class="chip">' + (st > 0 ? '🔥 <b>' + st + '</b> day' + (st > 1 ? 's' : '') : 'Goal <b>' + fmtL(goal) + ' L</b>') + '</span></div>' +
      '<section class="hero' + (total >= goal ? ' done' : '') + '" id="hero">' + heroSvg(pct) +
      '<div class="big">' + fmtL(total) + '<small>L</small></div>' +
      '<div class="of">of ' + fmtL(goal) + ' L · ' + (total >= goal ? '+' + fmtMl(total - goal) + ' ml over' : fmtMl(goal - total) + ' ml to go') + '</div>' +
      '<div class="pace ' + p.cls + '">' + p.txt + '</div></section>' +
      '<div class="quick">' + S.presets.map(ml => '<button class="qbtn" data-act="add" data-ml="' + ml + '">+' + ml + '<small>ml</small></button>').join('') + '</div>' +
      '<div class="drinks" role="radiogroup" aria-label="Drink type">' + Object.keys(TYPES).map(id =>
        '<button class="dchip' + (S.type === id ? ' on' : '') + '" role="radio" aria-checked="' + (S.type === id) + '" data-act="type" data-t="' + id + '">' + TYPES[id].i + ' ' + TYPES[id].n + '</button>').join('') + '</div>' +
      '<div class="actions"><button class="btn" data-act="custom">Custom amount</button><button class="btn ghost" data-act="undo"' + (log.length ? '' : ' disabled') + '>Undo last</button></div>' +
      installBanner() +
      (t ? '<div class="tip ' + t.c + '"><span class="ic">' + t.i + '</span><p><b>' + t.t + '</b>' + t.p + '</p></div>' : '') +
      '<div class="card"><h3>Today\'s extras</h3>' +
      '<div class="set"><div><div class="t">Workout or exercise</div><div class="d">Adds ' + S.bonus + ' ml to today\'s goal</div></div><label class="switch"><input type="checkbox" data-bonus="w"' + (d && d.w ? ' checked' : '') + ' aria-label="Workout day"><i></i></label></div>' +
      '<div class="set"><div><div class="t">Hot or humid day</div><div class="d">Adds ' + S.bonus + ' ml to today\'s goal</div></div><label class="switch"><input type="checkbox" data-bonus="h"' + (d && d.h ? ' checked' : '') + ' aria-label="Hot day"><i></i></label></div></div>' +
      (S.elec > 0 ? '<div class="card"><div class="row"><h2>Electrolytes</h2><span class="muted">' + fmtMl(elec) + ' / ' + fmtMl(S.elec) + ' ml</span></div>' +
        '<div class="meter" style="margin-top:10px"><i class="' + (elec >= S.elec ? 'hit' : '') + '" style="width:' + Math.min(100, elec / S.elec * 100) + '%"></i></div>' +
        '<p class="muted" style="margin-top:8px">ORS, soup and laban count here as well as toward your total.</p></div>' : '') +
      '<div class="card"><h2>Today\'s log</h2>' + (log.length ? '<ul class="entries">' + log.map(en =>
        '<li class="entry"><span class="e-ic">' + TYPES[en.ty].i + '</span><div><div class="e-name">' + TYPES[en.ty].n + '</div><div class="e-time">' + fmtTs(en.t) + '</div></div>' +
        '<span class="e-ml">' + fmtMl(en.ml) + ' ml</span>' +
        '<button class="x' + (ui.armed === en.id ? ' arm' : '') + '" data-act="rm" data-k="' + k + '" data-id="' + en.id + '" aria-label="Delete entry">' + (ui.armed === en.id ? 'Delete?' : '×') + '</button></li>').join('') + '</ul>'
        : '<div class="empty">Nothing logged yet. Tap a size above after each drink.</div>') + '</div></div>';
  }

  function rangeKeys(n) {
    const out = [];
    let k = today();
    for (let i = 0; i < n; i++) { out.unshift(k); k = addDays(k, -1); }
    return out;
  }

  function chartSvg(keys) {
    const W = 320, H = 156, L = 30, R = 6, T = 12, B = 22;
    const pw = W - L - R, ph = H - T - B, n = keys.length;
    const totals = keys.map(k => dayTotal(S.days[k]));
    const goalNow = dayGoal(today());
    const max = Math.max(goalNow, ...totals) * 1.08;
    const bw = pw / n * 0.62;
    const y = v => T + ph - (v / max) * ph;
    let s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Daily intake chart">' +
      '<defs><linearGradient id="barg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent2)"/><stop offset="1" style="stop-color:var(--accent)"/></linearGradient>' +
      '<linearGradient id="barhit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3FD07E"/><stop offset="1" stop-color="#12A150"/></linearGradient></defs>';
    s += '<line class="goal" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(goalNow) + '" y2="' + y(goalNow) + '"/>';
    s += '<text x="' + (L - 4) + '" y="' + (y(goalNow) + 3) + '" text-anchor="end">' + fmtL(goalNow) + '</text>';
    s += '<text x="' + (L - 4) + '" y="' + (T + ph + 3) + '" text-anchor="end">0</text>';
    keys.forEach((k, i) => {
      const x = L + (pw / n) * i + (pw / n - bw) / 2;
      const h = Math.max(totals[i] > 0 ? 2 : 0, (totals[i] / max) * ph);
      s += '<rect class="bar' + (met(k) ? ' hit' : '') + (k === today() ? ' today' : '') + '" data-act="day" data-k="' + k + '" x="' + x.toFixed(1) + '" y="' + (T + ph - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3"/>';
      const show = n <= 7 || (n <= 14 && i % 2 === (n - 1) % 2) || (n > 14 && (n - 1 - i) % 5 === 0);
      if (show) {
        const dt = parseKey(k);
        const lab = n <= 7 ? dt.toLocaleDateString('en-GB', { weekday: 'short' }) : String(dt.getDate());
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + lab + '</text>';
      }
    });
    return s + '</svg>';
  }

  function dayLabel(k) {
    if (k === today()) return 'Today';
    if (k === addDays(today(), -1)) return 'Yesterday';
    return parseKey(k).toLocaleDateString('en-GB', { weekday: 'long' });
  }

  function vHistory() {
    const keys = rangeKeys(ui.range);
    const tots = keys.map(k => dayTotal(S.days[k]));
    const logged = tots.filter(t => t > 0);
    const avg = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : 0;
    const hits = keys.filter(met).length;
    const best = Math.max(0, ...tots);
    return '<div class="scope-water"><div class="top"><div class="brand"><div><h1>Water history</h1><small>Your daily totals</small></div></div>' +
      '<div class="seg" role="tablist">' + [7, 14, 30].map(n => '<button class="' + (ui.range === n ? 'on' : '') + '" data-act="range" data-n="' + n + '">' + n + 'd</button>').join('') + '</div></div>' +
      '<div class="card" style="margin-top:0">' + chartSvg(keys) + '<p class="muted" style="margin-top:6px">Green bars reached the goal. Tap a bar to see or fix that day.</p></div>' +
      '<div class="stats">' +
      '<div class="stat"><div class="v">' + (avg ? fmtL(avg) + ' L' : '–') + '</div><div class="l">Average per logged day</div></div>' +
      '<div class="stat"><div class="v">' + hits + ' / ' + keys.length + '</div><div class="l">Days goal reached</div></div>' +
      '<div class="stat"><div class="v">' + (best ? fmtL(best) + ' L' : '–') + '</div><div class="l">Best day</div></div>' +
      '<div class="stat"><div class="v">' + streak() + '</div><div class="l">Current streak (days)</div></div></div>' +
      '<div class="card"><h2>Days</h2>' + keys.slice().reverse().map(k => {
        const t = dayTotal(S.days[k]), g = dayGoal(k);
        return '<button class="dayrow" data-act="day" data-k="' + k + '"><span class="dn">' + dayLabel(k) + '<small>' + parseKey(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '</small></span>' +
          '<span class="meter"><i class="' + (t >= g ? 'hit' : '') + '" style="width:' + Math.min(100, t / g * 100) + '%"></i></span><span class="dv">' + fmtL(t) + ' L</span></button>';
      }).join('') + '</div></div>';
  }

  function reminderTimes() {
    const s = toMin(S.rem.start), e = toMin(S.rem.end), out = [];
    if (e <= s) return out;
    for (let t = s; t <= e && out.length < 40; t += S.rem.every) out.push(t);
    return out;
  }

  function vRemindWeb() {
    const times = reminderTimes();
    return '<div class="top"><div class="brand"><div><h1>Reminders</h1><small>Drink times to follow</small></div></div></div>' +
      '<div class="card" style="margin-top:0"><h2>Reminders need the Android app</h2>' +
      '<p class="muted">A web app on ' + (isIOS() ? 'iPhone' : 'this device') + ' cannot schedule its own notifications. Use your phone\'s own tools with the schedule below.</p>' +
      '<div class="set"><div class="t">First drink</div><input type="time" data-set="rem-start" value="' + S.rem.start + '"></div>' +
      '<div class="set"><div class="t">Last drink</div><input type="time" data-set="rem-end" value="' + S.rem.end + '"></div>' +
      '<div class="set"><div class="t">Every</div><select data-set="rem-every" aria-label="Interval">' + [45, 60, 90, 120, 150, 180].map(n => '<option value="' + n + '"' + (S.rem.every === n ? ' selected' : '') + '>' + (n % 60 === 0 ? n / 60 + ' h' : n + ' min') + '</option>').join('') + '</select></div>' +
      (times.length ? '<div class="times">' + times.map(t => '<span>' + fmtMin(t) + '</span>').join('') + '</div>' : '<p class="muted" style="margin-top:10px">Set the last drink later than the first.</p>') + '</div>' +
      '<div class="card"><h2>Set reminders on your phone</h2><ol class="steps">' +
      '<li><span>Open the <b>Clock</b> app and add alarms at the times above.</span></li>' +
      '<li><span>Label each one <b>Drink water</b> and set it to repeat every day.</span></li>' +
      '<li><span>Or use <b>Shortcuts → Automation → Time of Day</b> to show a notification at each time.</span></li></ol>' +
      '<p class="muted" style="margin-top:8px">Automatic reminders, home-screen widgets and Galaxy Fit3 alerts are available in the Android app.</p></div>';
  }

  function vRemind() {
    if (!isNative()) return vRemindWeb();
    const times = reminderTimes();
    const native = isNative();
    const permBadge = !native ? '<span class="badge off">App only</span>' : ui.perm === 'granted' ? '<span class="badge">Allowed</span>' : ui.perm === 'denied' ? '<span class="badge off">Blocked</span>' : '<span class="badge off">Not allowed yet</span>';
    return '<div class="top"><div class="brand"><div><h1>Reminders</h1><small>Gentle nudges through the day</small></div></div></div>' +
      '<div class="card" style="margin-top:0"><div class="set"><div><div class="t">Drink reminders ' + permBadge + '</div><div class="d">' + (S.rem.on ? times.length + ' per day, repeating daily' : 'Off') + '</div></div>' +
      '<label class="switch"><input type="checkbox" data-set="rem-on"' + (S.rem.on ? ' checked' : '') + ' aria-label="Drink reminders"><i></i></label></div>' +
      '<div class="set"><div class="t">First reminder</div><input type="time" data-set="rem-start" value="' + S.rem.start + '"></div>' +
      '<div class="set"><div class="t">Last reminder</div><input type="time" data-set="rem-end" value="' + S.rem.end + '"></div>' +
      '<div class="set"><div class="t">Every</div><select data-set="rem-every" aria-label="Interval">' + [45, 60, 90, 120, 150, 180].map(n => '<option value="' + n + '"' + (S.rem.every === n ? ' selected' : '') + '>' + (n % 60 === 0 ? n / 60 + ' h' : n + ' min') + '</option>').join('') + '</select></div>' +
      '<div class="set"><div><div class="t">Quick-add buttons</div><div class="d">Show +250 and +500 ml on the notification</div></div><label class="switch"><input type="checkbox" data-set="rem-actions"' + (S.rem.actions ? ' checked' : '') + ' aria-label="Quick add buttons"><i></i></label></div>' +
      (times.length ? '<div class="times">' + times.map(t => '<span>' + fmtMin(t) + '</span>').join('') + '</div>' : '<p class="muted" style="margin-top:10px">Set the last reminder later than the first.</p>') +
      (ui.exact === 'denied' ? '<div class="tip warn"><span class="ic">⏰</span><p><b>Exact alarms are off</b>Android may delay reminders. <button class="btn sm" data-act="exact" style="margin-top:8px">Allow exact alarms</button></p></div>' : '') +
      '<div class="actions"><button class="btn" data-act="test"' + (native ? '' : ' disabled') + '>Send a test reminder</button></div></div>' +
      '<div class="card"><h2>Galaxy Fit3 setup</h2>' +
      '<p class="muted">The Fit3 cannot run apps itself. It mirrors this phone\'s notifications, so every Health+ water reminder buzzes your wrist.</p>' +
      '<ol class="steps"><li><span>Open the <b>Galaxy Wearable</b> app on this phone and select your Fit3.</span></li>' +
      '<li><span>Go to <b>Band settings → Notifications → App notifications</b>.</span></li>' +
      '<li><span>Switch on <b>Health+</b> in the list.</span></li>' +
      '<li><span>Optional: turn on <b>Show alerts even when phone in use</b> so the band still buzzes while you hold the phone.</span></li>' +
      '<li><span>Wear the band. It only mirrors alerts while it is on your wrist.</span></li></ol>' +
      '<p class="muted" style="margin-top:8px">Log your drinks on the phone. The band shows reminders. Steps, sleep and heart data come back to the Home tab through Samsung Health.</p></div>';
  }

  function widgetOptions() {
    const list = Array.from(new Set(S.presets.concat([S.widgetMl]))).sort((a, b) => a - b);
    return list.map(n => '<option value="' + n + '"' + (S.widgetMl === n ? ' selected' : '') + '>+' + n + ' ml</option>').join('');
  }

  function widgetCard() {
    if (!isNative()) {
      if (isStandalone()) return '';
      return '<div class="card"><h3>Install on your phone</h3><p class="muted">' + (isIOS() ? 'Open this page in Safari, tap Share, then Add to Home Screen. Start logging after you open it from the home screen, because data saved in Safari does not carry over.' : 'Use your browser menu and choose Install app or Add to Home screen.') + '</p>' +
        '<div class="actions"><button class="btn" data-act="install-help">Show the steps</button></div></div>';
    }
    return '<div class="card"><h3>Home-screen widgets</h3><p class="muted">Build a dashboard on your phone\'s home screen. Widgets show the scores from the last time you opened Health+, because Health Connect only shares data while the app is open.</p>' +
      '<div class="pins">' + [['scores', 'Scores', '4×2'], ['score', 'Single score', '2×2'], ['sleep', 'Sleep', '4×1'], ['stats', 'Daily stats', '4×2'], ['wide', 'Water', '2×1'], ['small', 'Water button', '1×1']].map(([k, n, z]) =>
        '<button class="pin" data-act="pin" data-kind="' + k + '"><img src="widgets/' + k + '.png" alt=""><b>' + n + '</b><small>' + z + '</small></button>').join('') + '</div>' +
      '<div class="set"><div><div class="t">Widget button adds</div></div><select data-set="wml" aria-label="Widget amount">' + widgetOptions() + '</select></div>' +
      '<p class="muted" style="margin-top:10px">Or touch and hold an empty spot on the home screen, tap Widgets, and choose Health+.</p></div>';
  }

  function sheetInstall() {
    const ios = isIOS();
    openSheet('<h2>Install Health+</h2>' +
      (ios ? '<ol class="steps"><li><span>Open this page in <b>Safari</b>. Other iPhone browsers cannot add it.</span></li>' +
        '<li><span>Tap the <b>Share</b> button (the square with an arrow).</span></li>' +
        '<li><span>Scroll and tap <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>' +
        '<li><span>Open <b>Health+</b> from your home screen and start logging there.</span></li></ol>' +
        '<p class="muted">Data saved while browsing in Safari stays in Safari. Install first, then log.</p>'
        : '<ol class="steps"><li><span>Open the browser menu (the three dots).</span></li><li><span>Tap <b>Install app</b> or <b>Add to Home screen</b>.</span></li><li><span>Open <b>Health+</b> from your home screen.</span></li></ol>') +
      '<div class="actions"><button class="btn primary" data-act="close">Got it</button></div>');
  }

  function vSettings() {
    return '<div class="top"><div class="brand"><div><h1>Settings</h1><small>Profile, targets, water and data</small></div></div></div>' +
      '<h2 class="sect">Health</h2>' + healthSettings() +
      '<div class="scope-water"><h2 class="sect">Hydration</h2>' +
      '<div class="card"><h3>Daily water goal</h3><div class="row"><div class="stepper"><button data-act="goal" data-d="-250" aria-label="Decrease goal">−</button><output>' + fmtL(S.goal) + ' L</output><button data-act="goal" data-d="250" aria-label="Increase goal">+</button></div></div>' +
      '<p class="muted" style="margin-top:10px">Default is 3.5 L. Set it to the amount your doctor advised.</p>' +
      '<div class="sep"></div>' +
      '<div class="set"><div><div class="t">Workout or hot day bonus</div></div><select data-set="bonus" aria-label="Bonus">' + [0, 250, 500, 750, 1000].map(n => '<option value="' + n + '"' + (S.bonus === n ? ' selected' : '') + '>+' + n + ' ml</option>').join('') + '</select></div>' +
      '<div class="set"><div><div class="t">Electrolyte target</div><div class="d">ORS, soup and laban. 0 turns it off</div></div><input type="number" inputmode="numeric" min="0" max="4000" step="50" data-set="elec" value="' + S.elec + '" aria-label="Electrolyte target ml"></div></div>' +
      '<div class="card"><h3>Quick-add sizes (ml)</h3><div class="row" style="gap:8px">' + S.presets.map((p, i) => '<input type="number" inputmode="numeric" min="25" max="2000" step="25" style="width:100%;text-align:center" data-set="preset" data-i="' + i + '" value="' + p + '" aria-label="Size ' + (i + 1) + '">').join('') + '</div></div>' +
      widgetCard() + '</div><h2 class="sect">App</h2>' +
      '<div class="card"><h3>Your data</h3><p class="muted">Everything is stored on this phone only. Export a backup before changing phones.</p>' +
      '<div class="actions"><button class="btn" data-act="export">Export backup</button><button class="btn" data-act="import">Restore backup</button></div>' +
      '<div class="actions"><button class="btn danger" data-act="reset">Erase all data</button></div></div>' +
      '<div class="card"><h3>About</h3><p class="muted">Health+ ' + VERSION + '. Readiness, sleep and activity scores from your band, plus water tracking. Scores are wellness estimates, not medical measurements or advice. If you have lasting dizziness, cramps or breathlessness, speak to your doctor. For chest pain, fainting or breathlessness at rest, seek emergency care.</p></div>';
  }

  /* ----------------------------------------------------------------- render */
  function renderNav() {
    const items = [['home', 'Today'], ['ready', 'Readiness'], ['sleep', 'Sleep'], ['act', 'Activity'], ['more', 'More']];
    const cur = navOf(ui.tab);
    $('#nav').innerHTML = items.map(([id, l]) => '<button class="' + (cur === id ? 'on' : '') + '" data-act="tab" data-tab="' + id + '" aria-current="' + (cur === id) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[id] + '</svg>' + l + '</button>').join('');
  }

  function render() {
    const main = $('#main');
    const top = main.scrollTop;
    ENG = null; INT = null;
    const views = { home: vHome, ready: vReady, sleep: vSleep, act: vAct, more: vMore, today: vToday, history: vHistory, trends: vTrends, journal: vJournal, workouts: vWorkouts, remind: () => '<div class="scope-water">' + vRemind() + '</div>', settings: vSettings };
    if (!views[ui.tab]) ui.tab = 'home';
    const back = navOf(ui.tab) === 'more' && ui.tab !== 'more' ? '<button class="back" data-act="tab" data-tab="more">‹ More</button>' : '';
    main.innerHTML = back + views[ui.tab]();
    ui.sweep = false;
    main.scrollTop = top;
    if (isNative()) setTimeout(healthPush, 0);
    main.dataset.tab = ui.tab;
    renderNav();
    if (ui.tab === 'today') {
      const k = today(), pct = Math.min(1, dayTotal(S.days[k]) / dayGoal(k));
      const w = main.querySelector('.water');
      if (w) requestAnimationFrame(() => requestAnimationFrame(() => { w.style.transform = 'translateY(' + levelY(pct) + 'px)'; }));
      lastPct = pct;
    }
  }

  /* ---------------------------------------------------------- toast & sheet */
  let toastTimer = null, toastUndo = null;
  function toast(msg, undo) {
    const el = $('#toast');
    toastUndo = undo || null;
    el.innerHTML = '<span>' + msg + '</span>' + (undo ? '<button data-act="toast-undo">Undo</button>' : '');
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), undo ? 5000 : 2600);
  }
  function openSheet(html) {
    const r = $('#sheet-root');
    r.innerHTML = '<div class="scrim" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + '</div>';
    r.classList.add('open');
    ui.sheet = true;
  }
  function closeSheet() {
    const r = $('#sheet-root');
    r.classList.remove('open');
    r.innerHTML = '';
    ui.sheet = null;
  }
  const typeOptions = sel => Object.keys(TYPES).map(id => '<option value="' + id + '"' + (sel === id ? ' selected' : '') + '>' + TYPES[id].n + '</option>').join('');

  function sheetCustom() {
    openSheet('<h2>Custom amount</h2><div class="field"><label for="c-ml">Amount (ml)</label><input id="c-ml" type="number" inputmode="numeric" min="10" max="3000" step="10" placeholder="e.g. 400"></div>' +
      '<div class="field"><label for="c-ty">Drink</label><select id="c-ty" style="width:100%">' + typeOptions(S.type) + '</select></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="custom-add">Add</button></div>');
    setTimeout(() => { const i = $('#c-ml'); if (i) i.focus(); }, 60);
  }

  function sheetDay(k) {
    const d = S.days[k], list = d ? d.e.slice().reverse() : [], g = dayGoal(k), t = dayTotal(d);
    const dflt = k === today() ? fromMin(nowMin()) : '12:00';
    openSheet('<h2>' + dayLabel(k) + ' · ' + parseKey(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + '</h2>' +
      '<p class="muted">' + fmtL(t) + ' L of ' + fmtL(g) + ' L' + (t >= g ? ' · goal reached' : '') + '</p>' +
      (list.length ? '<ul class="entries" style="margin-top:8px">' + list.map(en => '<li class="entry"><span class="e-ic">' + TYPES[en.ty].i + '</span><div><div class="e-name">' + TYPES[en.ty].n + '</div><div class="e-time">' + fmtTs(en.t) + '</div></div><span class="e-ml">' + fmtMl(en.ml) + ' ml</span><button class="x" data-act="sheet-rm" data-k="' + k + '" data-id="' + en.id + '" aria-label="Delete entry">×</button></li>').join('') + '</ul>' : '<div class="empty">No entries this day.</div>') +
      '<div class="sep"></div><h3 style="font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px">Add a missed drink</h3>' +
      '<div class="row" style="gap:8px"><input id="d-ml" type="number" inputmode="numeric" min="10" max="3000" step="10" placeholder="ml" style="width:100px;text-align:left"><select id="d-ty" style="flex:1">' + typeOptions('water') + '</select><input id="d-tm" type="time" value="' + dflt + '"></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Close</button><button class="btn primary" data-act="day-add" data-k="' + k + '">Add</button></div>');
  }

  function sheetBackup(mode) {
    if (mode === 'export') {
      openSheet('<h2>Backup</h2><p class="muted">Copy this text and keep it somewhere safe, such as a note or an email to yourself.</p><div class="field"><textarea id="bk" readonly>' + JSON.stringify(S) + '</textarea></div>' +
        '<div class="actions"><button class="btn ghost" data-act="close">Close</button><button class="btn primary" data-act="copy">Copy</button></div>');
    } else {
      openSheet('<h2>Restore backup</h2><p class="muted">Paste a backup here. It replaces the data on this phone.</p><div class="field"><textarea id="bk" placeholder="Paste backup text"></textarea></div>' +
        '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="restore">Restore</button></div>');
    }
  }

  /* ---------------------------------------------------------------- health */
  const HCB = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.HealthBridge) || null;
  const HE = () => window.HealthEngine;
  const MAIN_TABS = ['home', 'ready', 'sleep', 'act'];
  const navOf = t => (MAIN_TABS.includes(t) || t === 'more' ? t : 'more');
  const DEFAULT_TAGS = ['Late caffeine', 'Late meal', 'Big meal', 'Mounjaro dose', 'Hard workout', 'Travel', 'Stress', 'Sick', 'Nap', 'Late screen time', 'Fasting', 'Early start'];
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const hm = min => (isNum(min) ? Math.floor(min / 60) + 'h ' + pad(Math.round(min % 60)) + 'm' : '–');
  const clock = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let ENG = null, INT = null;
  function IN() {
    if (INT) return INT;
    const tags = {};
    Object.keys(S.journal).forEach(k => { if (S.journal[k].tags.length) tags[k] = S.journal[k].tags; });
    INT = window.HealthIntel.analyze(E(), { todayKey: today(), workouts: S.hcache ? S.hcache.workouts : [], tags, feedback: S.intelFb, sleepNeedH: S.health.sleepH });
    return INT;
  }
  function E() {
    if (ENG) return ENG;
    const water = k => { const d = S.days[k]; return d && d.e.length ? { total: dayTotal(d), goal: dayGoal(k) } : null; };
    const tags = {};
    Object.keys(S.journal).forEach(k => { if (S.journal[k].tags.length) tags[k] = S.journal[k].tags; });
    ENG = HE().compute(S.hcache || { days: [] }, water, S.health, today(), { tags });
    return ENG;
  }
  const connected = () => isNative() && ui.hc.status === 'available' && ui.hc.granted;
  const selKey = v => addDays(today(), -(ui.sel[v] || 0));

  async function hcStatus() {
    const b = HCB();
    if (!b) { ui.hc.status = 'na'; return; }
    try {
      const r = await b.status();
      ui.hc.status = r.status || 'unavailable';
      ui.hc.granted = !!r.granted;
      ui.hc.extraMissing = !!r.extraMissing;
      ui.hc.error = null;
    } catch (e) { ui.hc.status = 'error'; ui.hc.error = (e && e.message) || 'Could not check Health Connect'; }
  }

  function mergeCache(r) {
    const old = S.hcache || { days: [], workouts: [], vo2: [] };
    const m = {};
    old.days.forEach(d => { m[d.date] = d; });
    (r.days || []).forEach(d => { if (d && d.date) m[d.date] = d; });
    const cut = addDays(today(), -120), detailCut = addDays(today(), -13);
    const days = Object.keys(m).sort().filter(k => k >= cut).map(k => {
      const d = Object.assign({}, m[k]);
      if (k < detailCut) { delete d.stages; delete d.hrHourly; delete d.sleepHr; }
      return d;
    });
    const wm = {};
    (old.workouts || []).concat(r.workouts || []).forEach(w => { if (w && isNum(w.startMs)) wm[w.startMs] = w; });
    const vm = {};
    (old.vo2 || []).concat(r.vo2 || []).forEach(v => { if (Array.isArray(v) && isNum(v[0])) vm[v[0]] = v; });
    return sanitize({ hcache: {
      at: r.generatedMs || Date.now(), latestMs: r.latestMs || 0, missing: r.missing || [], days,
      workouts: Object.values(wm).filter(w => dkey(new Date(w.startMs)) >= cut), vo2: Object.values(vm)
    } }).hcache;
  }

  const healthTab = () => MAIN_TABS.includes(ui.tab) || ui.tab === 'trends' || ui.tab === 'workouts' || ui.tab === 'journal';
  async function hcRefresh(opts) {
    const b = HCB();
    if (!b || ui.hc.loading) return;
    await hcStatus();
    if (ui.hc.status !== 'available' || !ui.hc.granted) { if (healthTab()) render(); return; }
    if (!(opts && opts.force) && S.hcache && Date.now() - S.hcache.at < 2 * 60000) { if (healthTab()) render(); return; }
    ui.hc.loading = true;
    if (healthTab()) render();
    try {
      const r = await b.readSummary({ days: 30 });
      S.hcache = mergeCache(r);
      save();
      ui.sweep = true;
      ui.hc.error = null;
    } catch (e) { ui.hc.error = (e && e.message) || 'Could not read health data'; }
    ui.hc.loading = false;
    if (healthTab()) render();
  }

  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' d ago';
  }

  /* ------------------------------------------------------------ components */
  function ringSvg(v, cls, size, sw, label) {
    const r = (size - sw) / 2, c = size / 2, val = isNum(v) ? Math.round(v) : null;
    return '<svg class="ring ' + cls + (ui.sweep ? ' sweep' : '') + '" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="' + label + ' ' + (val === null ? 'no data' : val) + '">' +
      '<circle class="rt" cx="' + c + '" cy="' + c + '" r="' + r + '" stroke-width="' + sw + '"/>' +
      (val === null ? '' : '<circle class="ra" cx="' + c + '" cy="' + c + '" r="' + r + '" stroke-width="' + sw + '" pathLength="100" style="stroke-dasharray:' + Math.max(0.5, val) + ' 100" transform="rotate(-90 ' + c + ' ' + c + ')"/>') +
      '<text class="rn" x="' + c + '" y="' + c + '" dy=".36em" text-anchor="middle" style="font-size:' + Math.round(size * 0.33) + 'px">' + (val === null ? '–' : val) + '</text></svg>';
  }

  function topBar(title, sub, right) {
    return '<div class="top"><div class="brand"><div><h1>' + title + '</h1>' + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>' + (right || '') + '</div>';
  }

  function refreshBtn() {
    if (!connected()) return '';
    return '<button class="iconbtn' + (ui.hc.loading ? ' spin' : '') + '" data-act="hc-refresh" aria-label="Refresh health data"' + (ui.hc.loading ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button>';
  }

  function dayNav(view, max) {
    const off = ui.sel[view] || 0, k = selKey(view);
    const lab = off === 0 ? (view === 'sleep' ? 'Last night' : 'Today') : off === 1 ? (view === 'sleep' ? 'Night before last' : 'Yesterday') : parseKey(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return '<div class="dnav"><button data-act="dnav" data-v="' + view + '" data-d="1" aria-label="Previous day"' + (off >= (max || 13) ? ' disabled' : '') + '>‹</button><span>' + lab + '</span>' +
      '<button data-act="dnav" data-v="' + view + '" data-d="-1" aria-label="Next day"' + (off === 0 ? ' disabled' : '') + '>›</button></div>';
  }

  function bar(v, cls) {
    return '<span class="cbar ' + cls + ' ' + HE().bandOf(v) + '"><i style="width:' + (isNum(v) ? Math.max(2, v) : 0) + '%"></i></span>';
  }

  function contribCard(title, sc, names, order, valueFn, cls, missingNote) {
    const rows = order.map(k => {
      const v = sc ? sc.c[k] : undefined;
      if (!isNum(v)) {
        if (missingNote && missingNote[k]) return '<div class="crow na"><div class="ch"><span>' + names[k] + '</span><b>–</b></div><div class="cv">' + missingNote[k] + '</div></div>';
        return '';
      }
      return '<div class="crow"><div class="ch"><span>' + names[k] + '</span><b class="' + HE().bandOf(v) + '">' + HE().labelOf(v) + '</b></div>' + bar(v, cls) + '<div class="cv">' + valueFn(k) + '</div></div>';
    }).join('');
    return '<div class="card"><h3>' + title + '</h3>' + (rows || '<p class="muted">No contributors yet for this day.</p>') + '</div>';
  }

  function statusCards() {
    if (!isNative()) return '<div class="card"><h2>Scores need the Android app</h2><p class="muted">Readiness, sleep and activity come from your Galaxy Fit3 through Samsung Health and Health Connect, which only the Android app can read. Water logging works here.</p></div>';
    if (ui.hc.status === 'unavailable' || ui.hc.status === 'update_required' || ui.hc.status === 'error') {
      return '<div class="card"><h2>Health Connect is not ready</h2><p class="muted">' + (ui.hc.status === 'update_required' ? 'Health Connect needs an update in the Play Store.' : ui.hc.status === 'error' ? esc(ui.hc.error || 'Something went wrong.') : 'This phone does not have Health Connect. On Android 14 and newer it is built in under Settings. On older Android, install it from the Play Store.') + '</p>' +
        '<div class="actions"><button class="btn" data-act="hc-recheck">Check again</button></div></div>';
    }
    if (ui.hc.status !== 'unknown' && !ui.hc.granted) {
      return '<div class="card connect"><h2>Connect your Fit3 data</h2>' +
        '<p class="muted">Health+ reads, and never changes, your steps, exercise, calories, sleep, heart rate and blood oxygen from Health Connect. They come from the Fit3 through Samsung Health and stay on this phone.</p>' +
        '<ol class="steps"><li><span>Keep your Fit3 synced in <b>Samsung Health</b>.</span></li><li><span>Tap <b>Connect</b> and allow the data types.</span></li><li><span>Wear the band to bed. Scores fill in over a few days.</span></li></ol>' +
        '<div class="actions"><button class="btn primary" data-act="hc-connect">Connect</button></div></div>';
    }
    let out = '';
    if (connected() && ui.hc.error) out += '<div class="tip bad"><span class="ic">⚠️</span><p><b>Could not refresh</b>' + esc(ui.hc.error) + '</p></div>';
    if (connected() && S.hcache && S.hcache.latestMs && Date.now() - S.hcache.latestMs > 4 * 3600000) out += '<div class="tip warn"><span class="ic">⌚</span><p><b>Fit3 data is ' + ago(S.hcache.latestMs).replace(' ago', '') + ' old</b>Open Samsung Health so the band syncs, then refresh.</p></div>';
    return out;
  }

  /* ---------------------------------------------------------------- charts */
  function hrDayChart(hh, rest) {
    if (!Array.isArray(hh) || !hh.some(Boolean)) return '';
    const W = 320, H = 130, L = 26, R = 6, T = 10, B = 20, pw = W - L - R, ph = H - T - B;
    const vals = hh.filter(Boolean);
    const lo = Math.max(30, Math.min(...vals.map(x => x[1])) - 5), hi = Math.max(...vals.map(x => x[2])) + 5;
    const x = i => L + pw * (i + 0.5) / 24, y = v => T + ph - (v - lo) / (hi - lo) * ph;
    let band = '', line = '', s = '<svg class="chart hr" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Heart rate by hour">';
    const runs = [];
    let cur = [];
    hh.forEach((v, i) => { if (v) cur.push(i); else if (cur.length) { runs.push(cur); cur = []; } });
    if (cur.length) runs.push(cur);
    runs.forEach(run => {
      band += '<path class="band" d="M' + run.map(i => x(i).toFixed(1) + ' ' + y(hh[i][2]).toFixed(1)).join(' L') + ' L' + run.slice().reverse().map(i => x(i).toFixed(1) + ' ' + y(hh[i][1]).toFixed(1)).join(' L') + 'Z"/>';
      line += '<path class="line" d="M' + run.map(i => x(i).toFixed(1) + ' ' + y(hh[i][0]).toFixed(1)).join(' L') + '"/>';
    });
    if (isNum(rest)) s += '<line class="ref" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(rest).toFixed(1) + '" y2="' + y(rest).toFixed(1) + '"/>';
    s += band + line;
    s += '<text x="' + (L - 4) + '" y="' + (T + 4) + '" text-anchor="end">' + Math.round(hi) + '</text><text x="' + (L - 4) + '" y="' + (T + ph) + '" text-anchor="end">' + Math.round(lo) + '</text>';
    [0, 6, 12, 18].forEach(h => { s += '<text x="' + x(h).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' + pad(h) + ':00</text>'; });
    return s + '</svg>';
  }

  const STAGE = { 0: ['Awake', 0, 'aw'], 3: ['REM', 1, 'rem'], 1: ['Light', 2, 'li'], 4: ['Asleep', 2, 'as'], 2: ['Deep', 3, 'de'] };
  function hypnogram(d) {
    if (!d || !Array.isArray(d.stages) || !d.stages.length || !isNum(d.inBedMin)) return '';
    const W = 320, H = 150, L = 44, R = 6, T = 6, B = 22, pw = W - L - R, rowH = (H - T - B) / 4, tot = Math.max(1, d.inBedMin);
    let s = '<svg class="chart hyp" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Sleep stages through the night">';
    ['Awake', 'REM', 'Light', 'Deep'].forEach((n, i) => { s += '<text x="0" y="' + (T + rowH * i + rowH / 2 + 3).toFixed(1) + '">' + n + '</text><line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + (T + rowH * (i + 1)).toFixed(1) + '" y2="' + (T + rowH * (i + 1)).toFixed(1) + '"/>'; });
    d.stages.forEach(seg => {
      const st = STAGE[seg[2]] || STAGE[4];
      const x = L + seg[0] / tot * pw, w = Math.max(1, seg[1] / tot * pw);
      s += '<rect class="st ' + st[2] + '" x="' + x.toFixed(1) + '" y="' + (T + rowH * st[1] + 3).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + (rowH - 6).toFixed(1) + '" rx="2"/>';
    });
    if (isNum(d.sleepStartMs)) {
      s += '<text x="' + L + '" y="' + (H - 5) + '">' + clock(d.sleepStartMs) + '</text>';
      s += '<text x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end">' + clock(d.sleepStartMs + tot * 60000) + '</text>';
    }
    return s + '</svg>';
  }

  function lineChart(vals, opts) {
    opts = opts || {};
    const pts = vals.map((v, i) => [i, v]).filter(p => isNum(p[1]));
    if (pts.length < 2) return '';
    const W = 320, H = opts.h || 120, L = 30, R = 8, T = 10, B = opts.labels ? 20 : 8, pw = W - L - R, ph = H - T - B, n = vals.length;
    const lo = opts.min !== undefined ? opts.min : Math.min(...pts.map(p => p[1])), hi = opts.max !== undefined ? opts.max : Math.max(...pts.map(p => p[1]));
    const span = hi - lo || 1;
    const x = i => L + (n === 1 ? pw / 2 : pw * i / (n - 1)), y = v => T + ph - (v - lo) / span * ph;
    let s = '<svg class="chart lc ' + (opts.cls || '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (opts.label || 'Trend') + '">';
    s += '<path class="line" d="M' + pts.map(p => x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(' L') + '"/>';
    pts.forEach(p => { s += '<circle class="dot" cx="' + x(p[0]).toFixed(1) + '" cy="' + y(p[1]).toFixed(1) + '" r="' + (n > 40 ? 1.6 : 2.6) + '"/>'; });
    if (isNum(opts.mark)) { const p = pts.find(q => q[0] === opts.mark); if (p) s += '<circle class="mark" cx="' + x(p[0]).toFixed(1) + '" cy="' + y(p[1]).toFixed(1) + '" r="4.5"/>'; }
    const f = opts.fmt || (v => Math.round(v));
    s += '<text x="' + (L - 4) + '" y="' + (T + 4) + '" text-anchor="end">' + f(hi) + '</text><text x="' + (L - 4) + '" y="' + (T + ph) + '" text-anchor="end">' + f(lo) + '</text>';
    if (opts.labels) opts.labels.forEach(([i, t]) => { s += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="' + (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '">' + t + '</text>'; });
    return s + '</svg>';
  }

  function barChart(vals, opts) {
    opts = opts || {};
    const W = 320, H = opts.h || 130, L = 30, R = 6, T = 12, B = 20, pw = W - L - R, ph = H - T - B, n = vals.length;
    const nums = vals.filter(isNum);
    const hi = opts.max || Math.max(1, ...nums) * 1.08;
    const bw = pw / n * (n > 40 ? 0.7 : 0.6);
    let s = '<svg class="chart bc ' + (opts.cls || '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (opts.label || 'Chart') + '">';
    if (isNum(opts.ref)) { const yy = T + ph - opts.ref / hi * ph; s += '<line class="ref" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/>'; }
    vals.forEach((v, i) => {
      const x = L + pw / n * i + (pw / n - bw) / 2;
      const h = isNum(v) ? Math.max(2, v / hi * ph) : 0;
      const cls = opts.clsOf ? opts.clsOf(v, i) : '';
      s += '<rect class="b ' + cls + '" x="' + x.toFixed(1) + '" y="' + (T + ph - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(3, bw / 2).toFixed(1) + '"/>';
      if (opts.values && isNum(v)) s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (T + ph - h - 3).toFixed(1) + '" text-anchor="middle">' + Math.round(v) + '</text>';
    });
    s += '<text x="' + (L - 4) + '" y="' + (T + 4) + '" text-anchor="end">' + (opts.fmt ? opts.fmt(hi) : Math.round(hi)) + '</text><text x="' + (L - 4) + '" y="' + (T + ph) + '" text-anchor="end">0</text>';
    if (opts.labels) opts.labels.forEach(([i, t]) => { s += '<text x="' + (L + pw / n * (i + 0.5)).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' + t + '</text>'; });
    return s + '</svg>';
  }

  /* ----------------------------------------------------------------- today */
  function greeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  /* ------------------------------------------------------------- dashboard */
  const DASH = [
    ['rings', 'Scores', 'Readiness, Sleep and Activity rings', true],
    ['intel', 'Daily intelligence', 'What changed overnight, why, and what to do today', true],
    ['stats', 'Daily stats', 'Steps, resting heart rate, blood oxygen and water', true],
    ['sleepsum', 'Sleep summary', 'Last night and your bedtime tonight', true],
    ['hr', 'Heart rate today', 'Hourly heart rate with the range', true],
    ['activity', 'Activity', 'Steps toward your goal and inactive hours', true],
    ['water', 'Hydration', 'Today\'s water with quick-add buttons', true],
    ['week', 'Week at a glance', 'Last 7 days of each score', true],
    ['workout', 'Latest workout', 'Your most recent session', false],
    ['bedtime', 'Ideal bedtime', 'Your bedtime window on its own', false],
    ['tags', 'Today\'s tags', 'Tag what might affect tonight\'s sleep', true]
  ];
  const DASH_NAME = Object.fromEntries(DASH.map(x => [x[0], x]));

  function dashCards(R) {
    const t = R.today, k = today(), d = R.map[k] || {}, y = R.map[addDays(k, -1)] || {};
    const latestHr = () => { const xs = (S.hcache ? S.hcache.days : []).filter(x => isNum(x.restHr)); return xs.length ? xs[xs.length - 1].restHr : null; };
    return {
      rings: () => '<div class="rings3">' + [['ready', 'Readiness', t.ready], ['sleep', 'Sleep', t.sleep], ['act', 'Activity', t.act]].map(([id, n, sc]) =>
        '<button class="r3" data-act="tab" data-tab="' + id + '">' + ringSvg(sc ? sc.score : null, id, 96, 7, n) + '<span class="rl">' + n + '</span><span class="rb ' + HE().bandOf(sc ? sc.score : null) + '">' + HE().labelOf(sc ? sc.score : null) + '</span></button>').join('') + '</div>',
      intel: () => {
        if (!connected()) return '';
        const a = IN(), t = a.text;
        return '<button class="card intel ' + a.mode + '" data-act="intel" aria-label="Daily intelligence. ' + esc(t.headline) + '. Tap for details"><div class="row"><span class="ih">Daily intelligence</span><span class="mode ' + a.mode + '"><i></i>' + MODE[a.mode] + '</span></div>' +
          '<h2>' + esc(t.headline) + '</h2><p>' + esc(t.body) + ' ' + esc(t.action) + '</p>' +
          (a.chips.length ? '<div class="ichips">' + a.chips.map(c => '<span class="ichip ' + (c.worse ? 'worse' : 'better') + '">' + esc(c.text) + '</span>').join('') + '</div>' : '') +
          '<span class="imore">Details ›</span></button>';
      },
      stats: () => {
        const wt = dayTotal(S.days[k]), wg = dayGoal(k), rh = isNum(d.restHr) ? d.restHr : latestHr();
        const o2 = isNum(d.spo2Avg) ? d.spo2Avg : null;
        const tile = (cls, tab, label, val, pct) => '<button class="stile ' + cls + '" data-act="tab" data-tab="' + tab + '"><span class="sl"><i></i>' + label + '</span><b>' + val + '</b>' + (pct === null ? '' : '<span class="cbar ' + cls + '"><i style="width:' + Math.min(100, pct) + '%"></i></span>') + '</button>';
        return '<div class="sgrid">' +
          tile('act', 'act', 'Steps', isNum(d.steps) ? fmtMl(d.steps) : '–', isNum(d.steps) ? d.steps / S.health.stepGoal * 100 : null) +
          tile('heart', 'ready', 'Resting HR', isNum(rh) ? Math.round(rh) + '<small> bpm</small>' : '–', null) +
          tile('heart', 'ready', 'Blood oxygen', isNum(o2) ? Math.round(o2) + '<small>%</small>' : '–', null) +
          tile('water', 'today', 'Water', fmtL(wt) + '<small> L</small>', wt / wg * 100) + '</div>';
      },
      sleepsum: () => {
        if (!isNative()) return '';
        const bt = R.idealBedtime(), sc = t.sleep;
        return '<button class="card sleepsum" data-act="tab" data-tab="sleep">' + ringSvg(sc ? sc.score : null, 'sleep', 76, 6, 'Sleep score') +
          '<span class="rc-t"><small>Last night</small><b class="big3">' + (isNum(d.sleepMin) ? hm(d.sleepMin) : '–') + '</b>' +
          '<small>' + (isNum(d.sleepStartMs) ? clock(d.sleepStartMs) + ' to ' + clock(d.sleepEndMs) : 'No sleep recorded yet') + '</small>' +
          '<span class="bt">Bedtime tonight ' + bt.from + ' to ' + bt.to + '</span></span><span class="chev">›</span></button>';
      },
      bedtime: () => {
        if (!isNative()) return '';
        const bt = R.idealBedtime(), eve = new Date().getHours() >= 17;
        return '<button class="card rowcard" data-act="tab" data-tab="sleep"><span class="ti sleep"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS.sleep + '</svg></span><span class="rc-t"><b>' + (eve ? 'Bedtime tonight' : 'Your ideal bedtime') + '</b><small>' + bt.from + ' to ' + bt.to + (bt.basis === 'good' ? ', based on your best nights' : ', from your target') + '</small></span><span class="chev">›</span></button>';
      },
      hr: () => (d.hrHourly ? '<div class="card"><div class="row"><h3>Heart rate today</h3><span class="muted">' + (isNum(d.restHr) ? 'Resting ' + Math.round(d.restHr) + ' bpm' : '') + '</span></div>' + hrDayChart(d.hrHourly, d.restHr) +
        '<p class="muted small">Hourly average with the range. Lowest ' + (isNum(d.hrMin) ? d.hrMin : '–') + ', highest ' + (isNum(d.hrMax) ? d.hrMax : '–') + ' bpm.</p></div>' : ''),
      activity: () => {
        if (!isNum(d.steps)) return '';
        const hs = R.hourStats(k), pct = Math.min(100, d.steps / S.health.stepGoal * 100);
        return '<button class="card actcard" data-act="tab" data-tab="act"><div class="row"><h3>Activity</h3><span class="chev">›</span></div>' +
          '<div class="big2">' + fmtMl(d.steps) + '<small> of ' + fmtMl(S.health.stepGoal) + ' steps</small></div><span class="cbar act"><i style="width:' + pct + '%"></i></span>' +
          '<p class="muted small">' + (hs ? (hs.alerts ? hs.alerts + ' inactive hour' + (hs.alerts > 1 ? 's' : '') + ' so far. ' : 'No long sitting spells so far. ') : '') + (isNum(d.exMin) && d.exMin ? d.exMin + ' min of exercise.' : '') + '</p></button>';
      },
      water: () => {
        const wt = dayTotal(S.days[k]), wg = dayGoal(k), wp = Math.min(100, wt / wg * 100);
        return '<section class="card wsub scope-water"><div class="row"><h3>Hydration</h3><button class="link" data-act="tab" data-tab="today">Open ›</button></div>' +
          '<div class="big2">' + fmtL(wt) + '<small> of ' + fmtL(wg) + ' L</small></div>' +
          '<div class="wbar" role="img" aria-label="' + Math.round(wp) + ' percent of today\'s water goal"><i style="width:' + wp + '%"></i></div>' +
          '<div class="quick">' + S.presets.map(ml => '<button class="qbtn" data-act="add" data-ml="' + ml + '">+' + ml + '<small>ml</small></button>').join('') + '</div></section>';
      },
      week: () => {
        if (!connected()) return '';
        const rows = [['ready', 'Readiness'], ['sleep', 'Sleep'], ['act', 'Activity']].map(([m, n]) => {
          const ser = R.series(m, 8).slice(0, 7), vals = ser.map(x => x.v), nums = vals.filter(isNum);
          if (!nums.length) return '';
          const avg = Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
          return '<div class="wk ' + m + '"><span class="wn">' + n + '</span><span class="wb">' + vals.map(v => '<i class="' + HE().bandOf(v) + '" style="height:' + (isNum(v) ? Math.max(8, v) : 4) + '%"></i>').join('') + '</span><b>' + avg + '</b></div>';
        }).join('');
        return rows ? '<button class="card week" data-act="tab" data-tab="trends"><div class="row"><h3>Week at a glance</h3><span class="muted small">7-day average</span></div>' + rows + '</button>' : '';
      },
      workout: () => {
        if (!connected()) return '';
        const w = R.workouts(addDays(k, -29), k)[0];
        return '<div class="card"><div class="row"><h3>Latest workout</h3><button class="link" data-act="tab" data-tab="workouts">All ›</button></div>' + (w ? workoutRow(w) : '<p class="muted">No workouts in the last 30 days.</p>') + '</div>';
      },
      tags: () => {
        const jt = (S.journal[k] && S.journal[k].tags) || [];
        return '<div class="card"><div class="row"><h3>Today\'s tags</h3><button class="link" data-act="tab" data-tab="journal">Journal ›</button></div><p class="muted small">Tag what might affect tonight\'s sleep. Health+ learns which tags matter for you.</p>' +
          '<div class="tags">' + allTags().slice(0, 8).map(tg => '<button class="tag' + (jt.includes(tg) ? ' on' : '') + '" data-act="tag" data-k="' + k + '" data-t="' + esc(tg) + '">' + esc(tg) + '</button>').join('') + '</div></div>';
      }
    };
  }

  const MODE = { recover: 'Recover', maintain: 'Maintain', push: 'Push' };
  const CONF = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

  function sheetIntel() {
    const a = IN(), t = a.text, M = Object.fromEntries(window.HealthIntel.METRICS.map(m => [m.id, m]));
    const vote = S.intelVote[today()];
    const rows = Object.values(a.changes).sort((x, y) => (y.notable - x.notable) || Math.abs(y.z) - Math.abs(x.z)).map(c => {
      const m = M[c.id];
      const cls = !c.notable ? '' : m.good === 0 ? 'neutral' : c.worse ? 'worse' : 'better';
      return '<div class="irow"><div class="in"><b>' + m.name + '</b><small>14-day usual ' + m.fmt(c.base) + (c.base30 !== null && c.base30 !== undefined ? ', 30-day ' + m.fmt(c.base30) : '') + '</small></div>' +
        '<div class="iv"><b>' + m.fmt(c.value) + '</b><small class="' + cls + '">' + (Math.abs(c.z) < 0.5 ? 'usual' : m.dfmt(c.delta, c.base)) + '</small></div></div>';
    }).join('');
    const why = a.findings.slice(0, 3).map(f => '<div class="iwhy"><div class="row"><b>' + esc(f.headline) + '</b><span class="pill conf ' + f.confidence + '">' + CONF[f.confidence] + '</span></div><p>' + esc(f.evidenceText) + '</p></div>').join('');
    openSheet('<div class="row"><span class="mode ' + a.mode + '"><i></i>' + MODE[a.mode] + '</span><span class="muted small">' + parseKey(today()).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '</span></div>' +
      '<h2 style="margin-top:10px">' + esc(t.headline) + '</h2><p>' + esc(t.body) + '</p>' +
      '<div class="itoday ' + a.mode + '"><b>Today</b><p>' + esc(t.action) + '</p></div>' +
      (why ? '<h3 class="ish">Why we think so</h3>' + why : '') +
      (rows ? '<h3 class="ish">What changed</h3><p class="muted small">Last night and yesterday compared with your own usual levels.</p><div class="ilist">' + rows + '</div>' : '') +
      '<h3 class="ish">Was this helpful?</h3><div class="actions" style="margin-top:6px"><button class="btn' + (vote && vote.v === 'up' ? ' primary' : '') + '" data-act="intel-fb" data-v="up">Helpful</button><button class="btn' + (vote && vote.v === 'down' ? ' primary' : '') + '" data-act="intel-fb" data-v="down">Not helpful</button></div>' +
      '<p class="muted small" style="margin-top:14px">Written on your phone from your Health Connect data. Nothing is sent anywhere.</p>' +
      '<p class="muted small" style="margin-top:6px">Wellness insight from your band\'s data, not medical advice. If you feel unwell, talk to a doctor.</p>' +
      '<div class="actions"><button class="btn primary" data-act="close">Done</button></div>');
  }

  function vHome() {
    const R = E();
    let out = topBar(greeting(), new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (connected() && S.hcache && S.hcache.at ? '. Synced ' + ago(S.hcache.at) : ''), refreshBtn());
    out += statusCards();
    const cards = dashCards(R);
    S.dash.forEach(x => { if (x.on && cards[x.id]) out += cards[x.id](); });
    out += '<div class="actions dash-edit"><button class="btn" data-act="dash-edit">Edit dashboard</button></div>';
    out += installBanner();
    return out;
  }

  function sheetDash() {
    const n = S.dash.length;
    openSheet('<h2>Edit dashboard</h2><p class="muted">Choose the cards on Today and their order.</p><div class="dlist">' + S.dash.map((x, i) => {
      const meta = DASH_NAME[x.id];
      return '<div class="drow' + (x.on ? '' : ' off') + '"><div class="dt"><b>' + meta[1] + '</b><small>' + meta[2] + '</small></div>' +
        '<button class="dm" data-act="dash-move" data-i="' + i + '" data-d="-1" aria-label="Move ' + meta[1] + ' up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="dm" data-act="dash-move" data-i="' + i + '" data-d="1" aria-label="Move ' + meta[1] + ' down"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' +
        '<label class="switch"><input type="checkbox" data-set="dash-on" data-i="' + i + '"' + (x.on ? ' checked' : '') + ' aria-label="Show ' + meta[1] + '"><i></i></label></div>';
    }).join('') + '</div><div class="actions"><button class="btn ghost" data-act="dash-reset">Reset</button><button class="btn primary" data-act="close">Done</button></div>');
  }

  /* ---------------------------------------------------- health widget data */
  let lastHealthSnap = '';
  function healthPush() {
    const b = HB();
    if (!b || typeof b.setHealth !== 'function' || !connected()) return;
    const R = E(), t = R.today, k = today(), d = R.map[k] || {};
    const sc = x => (x ? { s: x.score, l: HE().labelOf(x.score) } : null);
    const xs = (S.hcache ? S.hcache.days : []).filter(x => isNum(x.restHr));
    const bt = R.idealBedtime();
    const sleep = sc(t.sleep) || (isNum(d.sleepMin) ? {} : null);
    if (sleep && isNum(d.sleepMin)) { sleep.min = d.sleepMin; if (isNum(d.sleepStartMs)) { sleep.from = clock(d.sleepStartMs); sleep.to = clock(d.sleepEndMs); } }
    const snap = {
      date: k, ready: sc(t.ready), sleep, act: sc(t.act),
      steps: isNum(d.steps) ? d.steps : undefined, stepGoal: S.health.stepGoal,
      restHr: isNum(d.restHr) ? Math.round(d.restHr) : xs.length ? Math.round(xs[xs.length - 1].restHr) : undefined,
      spo2: isNum(d.spo2Avg) ? d.spo2Avg : undefined, bedFrom: bt.from, bedTo: bt.to
    };
    const json = JSON.stringify(snap);
    if (json === lastHealthSnap) return;
    lastHealthSnap = json;
    try { b.setHealth({ data: json }); } catch (e) { /* ignore */ }
  }

  /** A widget tap can ask for a specific tab. */
  async function takeWidgetTab() {
    const b = HB();
    if (!b || typeof b.consumeTab !== 'function') return;
    try {
      const r = await b.consumeTab();
      const ok = ['home', 'ready', 'sleep', 'act', 'today', 'trends'];
      if (r && ok.includes(r.tab) && !ui.sheet) {
        ui.tab = r.tab; ui.sweep = true;
        if (MAIN_TABS.includes(r.tab)) ui.sel[r.tab] = 0;
        render(); $('#main').scrollTop = 0;
      }
    } catch (e) { /* ignore */ }
  }

  /* -------------------------------------------------------------- readiness */
  function vReady() {
    const R = E(), k = selKey('ready'), sc = R.day(k).ready, d = R.map[k] || {}, info = sc ? sc.info : {};
    let out = topBar('Readiness', null, refreshBtn()) + dayNav('ready');
    out += '<section class="hero2 ready">' + ringSvg(sc ? sc.score : null, 'ready', 190, 11, 'Readiness') +
      '<div class="h2l ' + HE().bandOf(sc ? sc.score : null) + '">' + HE().labelOf(sc ? sc.score : null) + '</div>';
    const ins = R.insight(k);
    out += '<p class="h2p">' + (sc ? ins.body : 'Readiness needs a night of sleep and a few days of heart rate history.') + '</p></section>';
    if (!connected()) out += statusCards();
    const N = HE().READY_N;
    const val = c => ({
      rhr: Math.round(info.restHr) + ' bpm, usual ' + Math.round(info.baseHr),
      hrv: info.hrv + ' ms, usual ' + Math.round(info.baseHrv),
      recovery: isNum(d.sleepHrLowMs) ? 'Lowest heart rate at ' + clock(d.sleepHrLowMs) + (info.lowPos <= 0.5 ? ', in the first half of the night' : ', late in the night') : '',
      night: 'Sleep score ' + sc.c.night,
      sleepBal: 'Averaging ' + hm(info.sleepAvg * 60) + ' over 2 weeks',
      prevDay: fmtMl(info.prevSteps) + ' steps yesterday',
      actBal: fmtMl(info.stepAvg) + ' steps a day over 2 weeks',
      spo2: info.spo2 + '% average overnight',
      hydration: fmtL(info.water) + ' of ' + fmtL(info.waterGoal) + ' L yesterday'
    })[c];
    out += contribCard('Contributors', sc, N, ['rhr', 'hrv', 'recovery', 'night', 'sleepBal', 'prevDay', 'actBal', 'spo2', 'hydration'], val, 'ready',
      connected() ? { hrv: 'Not shared by your band through Health Connect' } : null);
    const ser = R.series('restHr', 14);
    const lc = lineChart(ser.map(x => x.v), { label: 'Resting heart rate, last 14 days', cls: 'ready', mark: 13 - (ui.sel.ready || 0), labels: [[0, parseKey(ser[0].date).getDate()], [13, 'Today']] });
    if (lc) out += '<div class="card"><h3>Resting heart rate</h3>' + lc + '<p class="muted small">Lower than your usual level often means good recovery.</p></div>';
    const o2 = R.series('spo2Avg', 14);
    const lc2 = lineChart(o2.map(x => x.v), { label: 'Blood oxygen, last 14 days', cls: 'heart', fmt: v => Math.round(v) + '%', labels: [[0, parseKey(o2[0].date).getDate()], [13, 'Today']] });
    if (lc2) out += '<div class="card"><h3>Blood oxygen</h3>' + lc2 + '</div>';
    return out;
  }

  /* ------------------------------------------------------------------ sleep */
  function vSleep() {
    const R = E(), k = selKey('sleep'), sc = R.day(k).sleep, d = R.map[k] || {};
    let out = topBar('Sleep', null, refreshBtn()) + dayNav('sleep');
    out += '<section class="hero2 sleep">' + ringSvg(sc ? sc.score : null, 'sleep', 190, 11, 'Sleep score') +
      '<div class="h2l ' + HE().bandOf(sc ? sc.score : null) + '">' + HE().labelOf(sc ? sc.score : null) + '</div>' +
      (isNum(d.sleepStartMs) ? '<p class="h2p">' + clock(d.sleepStartMs) + ' to ' + clock(d.sleepEndMs) + (d.napMin > 10 ? '. Plus ' + hm(d.napMin) + ' of naps' : '') + '</p>' : '<p class="h2p">No sleep recorded for this night. Wear the Fit3 to bed and keep sleep tracking on in Samsung Health.</p>') + '</section>';
    if (!connected()) out += statusCards();
    if (isNum(d.sleepMin)) {
      const main = isNum(d.mainSleepMin) ? d.mainSleepMin : d.sleepMin;
      out += '<div class="stats3"><div><b>' + hm(d.sleepMin) + '</b><small>Total sleep</small></div><div><b>' + hm(d.inBedMin) + '</b><small>Time in bed</small></div><div><b>' + (isNum(d.inBedMin) && d.inBedMin ? Math.round(main / d.inBedMin * 100) + '%' : '–') + '</b><small>Efficiency</small></div></div>';
    }
    const hyp = hypnogram(d);
    if (hyp) out += '<div class="card"><h3>Sleep stages</h3>' + hyp + '</div>';
    if (d.stagesOk) {
      const main = isNum(d.mainSleepMin) ? d.mainSleepMin : d.sleepMin, tot = d.inBedMin || main;
      out += '<div class="card"><h3>Time in each stage</h3>' + [['Awake', d.awakeMin, 'aw'], ['REM', d.remMin, 'rem'], ['Light', d.lightMin, 'li'], ['Deep', d.deepMin, 'de']].map(([n, m, c]) =>
        '<div class="stg"><span class="sn"><i class="' + c + '"></i>' + n + '</span><span class="cbar ' + c + '"><i style="width:' + Math.min(100, (m || 0) / tot * 100) + '%"></i></span><span class="sv">' + hm(m || 0) + '<small>' + Math.round((m || 0) / tot * 100) + '%</small></span></div>').join('') + '</div>';
    }
    const N = HE().SLEEP_N;
    const mid = isNum(d.sleepStartMs) ? clock((d.sleepStartMs + d.sleepEndMs) / 2) : '';
    const val = c => ({
      total: hm(d.sleepMin) + ', you need about ' + S.health.sleepH + ' h',
      efficiency: (d.inBedMin ? Math.round((d.mainSleepMin || d.sleepMin) / d.inBedMin * 100) : '–') + '% of time in bed asleep',
      restfulness: (d.awakeCount || 0) + ' wake-up' + (d.awakeCount === 1 ? '' : 's') + ', ' + hm(d.awakeMin || 0) + ' awake',
      rem: hm(d.remMin) + ' of REM',
      deep: hm(d.deepMin) + ' of deep sleep',
      latency: Math.round(d.latencyMin) + ' min to fall asleep',
      timing: 'Midpoint of sleep at ' + mid
    })[c];
    out += contribCard('Contributors', sc, N, ['total', 'efficiency', 'restfulness', 'rem', 'deep', 'latency', 'timing'], val, 'sleep', null);
    if (Array.isArray(d.sleepHr) && d.sleepHr.filter(isNum).length >= 3) {
      const lowIdx = isNum(d.sleepHrLowMs) ? Math.round((d.sleepHrLowMs - d.sleepStartMs) / 600000) : null;
      out += '<div class="card"><div class="row"><h3>Sleeping heart rate</h3><span class="muted">Lowest ' + d.sleepHrLow + ' bpm</span></div>' +
        lineChart(d.sleepHr, { label: 'Heart rate during sleep', cls: 'sleep', mark: lowIdx, labels: [[0, clock(d.sleepStartMs)], [d.sleepHr.length - 1, clock(d.sleepEndMs)]] }) +
        '<p class="muted small">Average ' + d.sleepHrAvg + ' bpm. Reaching your lowest heart rate in the first half of the night is a sign of good recovery.</p></div>';
    }
    const debt = R.sleepDebt(), bt = R.idealBedtime(), bc = R.bedtimeConsistency();
    if (debt) out += '<div class="card"><div class="row"><h3>Sleep debt</h3><span class="pill ' + (debt.level === 'None' || debt.level === 'Low' ? 'good' : 'fair') + '">' + debt.level + '</span></div><p class="muted">' + (debt.hours < 1 ? 'You have been getting the sleep you need over the past two weeks.' : 'About ' + debt.hours + ' h short over the past two weeks, with recent nights counting more. Going to bed 30 minutes earlier for a few nights pays it back.') + '</p></div>';
    out += '<div class="card"><h3>Ideal bedtime</h3><div class="big2">' + bt.from + ' to ' + bt.to + '</div><p class="muted">' + (bt.basis === 'good' ? 'Based on the bedtimes of your ' + bt.nights + ' best-scoring nights.' : 'From your target bedtime. After 4 nights with a sleep score of 80 or more, this comes from your best nights.') + '</p>' +
      (bc ? '<div class="sep"></div><div class="row"><span>Bedtime consistency</span><b>' + bc.level + '</b></div><p class="muted small">Typical bedtime ' + bc.avg + ', varying by about ' + bc.sdMin + ' min.</p>' : '') + '</div>';
    return out;
  }

  /* --------------------------------------------------------------- activity */
  function vAct() {
    const R = E(), k = selKey('act'), sc = R.day(k).act, d = R.map[k] || {}, info = sc ? sc.info : {};
    let out = topBar('Activity', null, refreshBtn()) + dayNav('act');
    out += '<section class="hero2 act">' + ringSvg(sc ? sc.score : null, 'act', 190, 11, 'Activity score') +
      '<div class="h2l ' + HE().bandOf(sc ? sc.score : null) + '">' + HE().labelOf(sc ? sc.score : null) + '</div>' +
      '<p class="h2p">' + (isNum(d.steps) ? fmtMl(d.steps) + ' of ' + fmtMl(S.health.stepGoal) + ' steps' : 'No activity data for this day yet.') + '</p></section>';
    if (!connected()) out += statusCards();
    if (isNum(d.steps)) {
      out += '<div class="stats3 four"><div><b>' + fmtMl(d.steps) + '</b><small>Steps</small></div><div><b>' + (isNum(d.distanceM) ? (Math.round(d.distanceM / 100) / 10) + ' km' : '–') + '</b><small>Distance</small></div>' +
        '<div><b>' + (isNum(d.kcal) ? fmtMl(d.kcal) : '–') + '</b><small>Total kcal</small></div><div><b>' + (isNum(d.exMin) ? d.exMin + ' min' : '–') + '</b><small>Exercise</small></div></div>';
    }
    if (Array.isArray(d.stepsHourly)) {
      const hs = R.hourStats(k);
      out += '<div class="card"><div class="row"><h3>Steps by hour</h3><span class="muted">' + (hs ? hs.alerts + ' inactive hour' + (hs.alerts === 1 ? '' : 's') : '') + '</span></div>' +
        barChart(d.stepsHourly, { label: 'Steps by hour', cls: 'act', clsOf: (v, i) => (i >= 8 && i < 22 && (v || 0) < 100 && (k !== today() || i < new Date().getHours()) ? 'idle' : ''), labels: [[0, '00'], [6, '06'], [12, '12'], [18, '18']], fmt: v => fmtMl(v) }) +
        '<p class="muted small">Amber bars are waking hours with almost no steps. A short walk each hour keeps "Stay active" high.</p></div>';
    }
    const N = HE().ACT_N;
    const val = c => ({
      stayActive: info.sedentary + ' of ' + info.checked + ' waking hours inactive',
      moveHourly: info.active + ' of ' + info.checked + ' hours with 250+ steps',
      targets: (isNum(d.steps) ? fmtMl(d.steps) : '–') + ' steps, goal ' + fmtMl(S.health.stepGoal),
      trainFreq: info.trainDays + ' workout day' + (info.trainDays === 1 ? '' : 's') + ' this week',
      trainVol: Math.round(info.exWeek || 0) + ' of ' + S.health.exMinWeek + ' exercise min this week',
      recoveryTime: info.restDays + ' easier day' + (info.restDays === 1 ? '' : 's') + ' this week'
    })[c];
    out += contribCard('Contributors', sc, N, ['stayActive', 'moveHourly', 'targets', 'trainFreq', 'trainVol', 'recoveryTime'], val, 'act', null);
    const ws = R.workouts(k, k);
    out += '<div class="card"><div class="row"><h3>Workouts</h3><button class="link" data-act="tab" data-tab="workouts">All ›</button></div>' + (ws.length ? ws.map(workoutRow).join('') : '<p class="muted">No workouts recorded this day. Start one on the Fit3 or in Samsung Health.</p>') + '</div>';
    const vo = R.vo2();
    out += '<div class="card"><h3>Cardio capacity</h3>' + (vo ? '<div class="big2">' + vo.value + '<small> VO₂ max</small></div><p class="muted">' + (vo.level ? vo.level + ' for your age and sex. ' : 'Add your age and sex in Settings to see how this compares. ') + 'Measured ' + new Date(vo.ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '.</p>' +
      (vo.history.length >= 2 ? lineChart(vo.history.map(x => x[1]), { label: 'VO2 max history', cls: 'act', h: 90 }) : '')
      : '<p class="muted">No VO₂ max readings in Health Connect. Samsung Health estimates it after outdoor runs with the Fit3. Allow Cardio fitness in Health Connect to bring it in.</p>') + '</div>';
    return out;
  }

  function workoutRow(w) {
    const min = Math.round((w.endMs - w.startMs) / 60000);
    return '<div class="wrow"><span class="ti act"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS.act + '</svg></span><div class="wt"><b>' + esc(w.title || w.type) + '</b><small>' +
      new Date(w.startMs).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + clock(w.startMs) + '</small></div><div class="wv"><b>' + min + ' min</b>' + (isNum(w.hrAvg) ? '<small>' + w.hrAvg + ' bpm avg</small>' : '') + '</div></div>';
  }

  /* ------------------------------------------------------------------- more */
  const MORE = [
    ['today', 'Hydration', 'Log water and drinks'],
    ['history', 'Water history', 'Daily water totals'],
    ['trends', 'Trends', 'Scores and vitals over time'],
    ['journal', 'Journal', 'Tags, notes and what affects you'],
    ['workouts', 'Workouts', 'Sessions from your Fit3'],
    ['remind', 'Reminders', 'Water reminders on your band'],
    ['settings', 'Settings', 'Targets, profile and data']
  ];
  function vMore() {
    return topBar('More', 'Health+ ' + VERSION) + '<div class="card list">' + MORE.map(([id, n, s]) =>
      '<button class="lrow" data-act="tab" data-tab="' + id + '"><span class="ti ' + (id === 'today' || id === 'history' || id === 'remind' ? 'water' : id === 'workouts' ? 'act' : id === 'journal' ? 'sleep' : 'ready') + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[id] + '</svg></span><span class="rc-t"><b>' + n + '</b><small>' + s + '</small></span><span class="chev">›</span></button>').join('') + '</div>' +
      (connected() ? '<div class="actions"><button class="btn" data-act="hc-summary">Copy weekly summary</button><button class="btn" data-act="hc-manage">Health Connect access</button></div>' : '');
  }

  /* ----------------------------------------------------------------- trends */
  const TMETRICS = [
    ['ready', 'Readiness', 'ready', v => Math.round(v)], ['sleep', 'Sleep score', 'sleep', v => Math.round(v)], ['act', 'Activity score', 'act', v => Math.round(v)],
    ['restHr', 'Resting HR', 'heart', v => Math.round(v) + ' bpm'], ['sleepH', 'Total sleep', 'sleep', v => hm(v * 60)], ['bedtime', 'Bedtime', 'sleep', v => HE().fromEve(v)],
    ['steps', 'Steps', 'act', v => fmtMl(v)], ['exMin', 'Exercise', 'act', v => Math.round(v) + ' min'], ['spo2Avg', 'Blood oxygen', 'heart', v => (Math.round(v * 10) / 10) + '%'],
    ['hrv', 'HRV', 'ready', v => Math.round(v) + ' ms'], ['water', 'Water', 'water', v => (Math.round(v * 10) / 10) + ' L']
  ];
  function vTrends() {
    const R = E(), m = TMETRICS.find(x => x[0] === ui.trend.m) || TMETRICS[0], n = ui.trend.n;
    const ser = R.series(m[0], n), prev = R.series(m[0], n * 2).slice(0, n);
    const vals = ser.map(x => x.v), nums = vals.filter(isNum), pn = prev.map(x => x.v).filter(isNum);
    const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    const pavg = pn.length ? pn.reduce((a, b) => a + b, 0) / pn.length : null;
    const isScore = ['ready', 'sleep', 'act'].includes(m[0]);
    let out = topBar('Trends', null) +
      '<div class="chips">' + TMETRICS.filter(x => x[0] !== 'hrv' || R.series('hrv', 30).some(y => isNum(y.v))).map(x => '<button class="chip2' + (x[0] === m[0] ? ' on' : '') + '" data-act="trend-m" data-m="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' +
      '<div class="seg" role="tablist" style="margin-top:12px">' + [7, 30, 90].map(v => '<button class="' + (n === v ? 'on' : '') + '" data-act="trend-n" data-n="' + v + '">' + (v === 7 ? 'Week' : v === 30 ? 'Month' : '3 months') + '</button>').join('') + '</div>';
    const labels = n === 7 ? ser.map((x, i) => [i, parseKey(x.date).toLocaleDateString('en-GB', { weekday: 'narrow' })]) : [[0, parseKey(ser[0].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })], [n - 1, 'Today']];
    let chart = '';
    if (nums.length >= 2) {
      chart = (isScore || ['steps', 'exMin', 'water', 'sleepH'].includes(m[0]))
        ? barChart(vals, { label: m[1], cls: m[2], max: isScore ? 100 : undefined, ref: isScore ? 85 : m[0] === 'steps' ? S.health.stepGoal : m[0] === 'sleepH' ? S.health.sleepH : undefined, labels, values: n === 7, fmt: m[0] === 'sleepH' ? v => Math.round(v) + 'h' : m[0] === 'water' ? v => (Math.round(v * 10) / 10) : undefined, clsOf: isScore ? v => HE().bandOf(v) : undefined })
        : lineChart(vals, { label: m[1], cls: m[2], labels, fmt: m[0] === 'bedtime' ? v => HE().fromEve(v) : m[0] === 'spo2Avg' ? v => Math.round(v) + '%' : undefined });
    }
    out += '<div class="card">' + (chart || '<p class="muted">Not enough data for this range yet.</p>') + '</div>';
    if (avg !== null) {
      const diff = pavg !== null ? avg - pavg : null;
      out += '<div class="stats3"><div><b>' + m[3](avg) + '</b><small>Average</small></div><div><b>' + m[3](m[0] === 'bedtime' || m[0] === 'restHr' ? Math.min(...nums) : Math.max(...nums)) + '</b><small>' + (m[0] === 'bedtime' ? 'Earliest' : m[0] === 'restHr' ? 'Lowest' : 'Best') + '</small></div>' +
        '<div><b>' + (diff === null ? '–' : (diff >= 0 ? '+' : '−') + (m[0] === 'bedtime' ? Math.abs(Math.round(diff)) + ' min' : m[0] === 'sleepH' ? hm(Math.abs(diff) * 60) : String(m[3](Math.abs(diff))).replace(/^([\d.,]+).*/, '$1'))) + '</b><small>vs previous ' + (n === 7 ? 'week' : n === 30 ? 'month' : '3 months') + '</small></div></div>';
    }
    return out;
  }

  /* ---------------------------------------------------------------- journal */
  function allTags() { return DEFAULT_TAGS.concat(S.customTags.filter(t => !DEFAULT_TAGS.includes(t))); }
  function vJournal() {
    const k = selKey('journal'), j = S.journal[k] || { tags: [], note: '' };
    let out = topBar('Journal', null) + dayNav('journal', 60);
    out += '<div class="card"><h3>Tags</h3><div class="tags">' + allTags().map(tg => '<button class="tag' + (j.tags.includes(tg) ? ' on' : '') + '" data-act="tag" data-k="' + k + '" data-t="' + esc(tg) + '">' + esc(tg) + '</button>').join('') +
      '<button class="tag add" data-act="tag-new">+ New tag</button></div></div>';
    out += '<div class="card"><h3>Note</h3><textarea class="note" data-set="jnote" data-k="' + k + '" placeholder="How did you feel? Anything unusual?" maxlength="1000">' + esc(j.note || '') + '</textarea></div>';
    const fx = E().tagEffects();
    out += '<div class="card"><h3>What affects you</h3>' + (fx.length ? fx.map(f =>
      '<div class="fx"><b>' + esc(f.tag) + '</b><span>' + (f.sleep === 0 ? 'No clear effect on' : (f.sleep > 0 ? '+' : '−') + Math.abs(f.sleep) + ' points') + ' sleep score' + (f.ready !== null && f.ready !== 0 ? ', ' + (f.ready > 0 ? '+' : '−') + Math.abs(f.ready) + ' readiness' : '') + ' the next day</span><small>' + f.n + ' tagged days</small></div>').join('')
      : '<p class="muted">Tag at least 3 days with the same tag and Health+ compares the following night\'s scores with your other days.</p>') + '</div>';
    const recent = Object.keys(S.journal).filter(x => (S.journal[x].tags.length || S.journal[x].note)).sort().reverse().slice(0, 10);
    if (recent.length) out += '<div class="card"><h3>Recent entries</h3>' + recent.map(x => '<div class="jr"><b>' + parseKey(x).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + '</b><span>' + esc(S.journal[x].tags.join(', ')) + (S.journal[x].note ? (S.journal[x].tags.length ? '. ' : '') + esc(S.journal[x].note.slice(0, 80)) : '') + '</span></div>').join('') + '</div>';
    return out;
  }

  /* --------------------------------------------------------------- workouts */
  function vWorkouts() {
    const R = E(), list = R.workouts(addDays(today(), -89), today());
    const wk = R.workouts(addDays(today(), -6), today());
    const wkMin = wk.reduce((a, w) => a + Math.round((w.endMs - w.startMs) / 60000), 0);
    let out = topBar('Workouts', 'Last 90 days');
    out += '<div class="stats3"><div><b>' + wk.length + '</b><small>This week</small></div><div><b>' + wkMin + ' min</b><small>Week total</small></div><div><b>' + list.length + '</b><small>90 days</small></div></div>';
    out += '<div class="card">' + (list.length ? list.map(workoutRow).join('') : '<p class="muted">No workouts yet. Sessions you record on the Fit3 or in Samsung Health show up here.</p>') + '</div>';
    return out;
  }

  function sheetSummary() {
    openSheet('<h2>Weekly summary</h2><div class="field"><textarea id="bk" readonly>' + HE().summaryText(E(), today()) + '</textarea></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Close</button><button class="btn primary" data-act="copy">Copy</button></div>');
  }

  function sheetNewTag() {
    openSheet('<h2>New tag</h2><div class="field"><label for="tg-n">Name</label><input id="tg-n" type="text" maxlength="24" placeholder="For example: Evening walk"></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="tag-save">Add tag</button></div>');
    setTimeout(() => { const i = $('#tg-n'); if (i) i.focus(); }, 50);
  }

  function healthSettings() {
    const h = S.health;
    const num = (k, v, min, max, step, label) => '<div class="set"><div class="t">' + label + '</div><input type="number" inputmode="decimal" min="' + min + '" max="' + max + '" step="' + step + '" data-set="hcfg" data-k="' + k + '" value="' + (v === null ? '' : v) + '" aria-label="' + label + '"></div>';
    return '<div class="card"><h3>Profile</h3>' + num('age', h.age, 13, 100, 1, 'Age') +
      '<div class="set"><div class="t">Sex</div><select data-set="hcfg" data-k="sex" aria-label="Sex"><option value=""' + (!h.sex ? ' selected' : '') + '>Not set</option><option value="m"' + (h.sex === 'm' ? ' selected' : '') + '>Male</option><option value="f"' + (h.sex === 'f' ? ' selected' : '') + '>Female</option></select></div>' +
      '<p class="muted small">Used only to compare cardio capacity with your age group.</p></div>' +
      '<div class="card"><h3>Targets</h3>' +
      num('stepGoal', h.stepGoal, 1000, 50000, 500, 'Daily steps') +
      num('exMinWeek', h.exMinWeek, 30, 2000, 15, 'Exercise minutes per week') +
      num('sleepH', h.sleepH, 4, 12, 0.5, 'Sleep you need (hours)') +
      '<div class="set"><div class="t">Target bedtime</div><input type="time" data-set="hcfg" data-k="bedtime" value="' + h.bedtime + '" aria-label="Target bedtime"></div></div>' +
      (isNative() ? '<div class="card"><h3>Health Connect</h3><p class="muted">' + (connected() ? 'Connected.' + (ui.hc.extraMissing ? ' Cardio fitness, HRV and device resting heart rate are not allowed yet; allow them if your band shares them.' : '') : 'Not connected.') + '</p>' +
        '<div class="actions">' + (connected() ? '<button class="btn" data-act="hc-manage">Manage access</button>' + (ui.hc.extraMissing ? '<button class="btn" data-act="hc-connect">Allow more</button>' : '') : '<button class="btn primary" data-act="hc-connect">Connect</button>') + '</div></div>' : '');
  }

  /* ------------------------------------------------------- home-screen widgets */
  const HB = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.HydrateBridge) || null;
  let widgetTimer = null;
  function queueWidget() {
    if (!HB()) return;
    clearTimeout(widgetTimer);
    widgetTimer = setTimeout(widgetPush, 150);
  }
  function widgetPush() {
    const bridge = HB();
    if (!bridge || !S) return;
    const k = today();
    try {
      bridge.setState({ date: k, total: dayTotal(S.days[k]), goal: dayGoal(k), baseGoal: S.goal, addMl: S.widgetMl });
    } catch (e) { /* ignore */ }
  }
  /** Bring in water that was added from the home-screen widgets while the app was closed. */
  async function widgetPull() {
    const bridge = HB();
    if (!bridge) return 0;
    let n = 0;
    try {
      const r = await bridge.drainPending();
      (r && r.entries || []).forEach(en => {
        if (en && Number.isFinite(en.t) && Number.isFinite(en.ml) && addEntry(en.ml, 'water', { k: dkey(new Date(en.t)), t: en.t })) n++;
      });
    } catch (e) { /* ignore */ }
    widgetPush();
    if (n) { render(); toast('Added ' + n + ' drink' + (n > 1 ? 's' : '') + ' from the widget'); }
    return n;
  }

  /* --------------------------------------------------------- notifications */
  async function refreshPerm() {
    const LN = nativeLN();
    if (!LN) { ui.perm = 'na'; ui.exact = 'na'; return; }
    try { ui.perm = (await LN.checkPermissions()).display; } catch (e) { ui.perm = 'unknown'; }
    try { if (LN.checkExactNotificationSetting) ui.exact = (await LN.checkExactNotificationSetting()).exact_alarm; } catch (e) { ui.exact = 'unknown'; }
  }

  async function setupNative() {
    const LN = nativeLN();
    if (!LN) return;
    try { await LN.createChannel({ id: 'hydrate', name: 'Water reminders', description: 'Drink reminders', importance: 4, visibility: 1, vibration: true }); } catch (e) { /* ignore */ }
    try {
      await LN.registerActionTypes({ types: [{ id: 'HYDRATE', actions: [{ id: 'add250', title: '+250 ml' }, { id: 'add500', title: '+500 ml' }] }] });
    } catch (e) { /* ignore */ }
    try {
      await LN.addListener('localNotificationActionPerformed', ev => {
        const a = ev && ev.actionId;
        if (a === 'add250' || a === 'add500') {
          const ml = a === 'add250' ? 250 : 500;
          const r = addEntry(ml, 'water');
          if (r) { ui.tab = 'today'; render(); toast('Added ' + ml + ' ml' + (r.crossed ? ' · goal reached' : '')); }
        } else { ui.tab = 'today'; render(); }
      });
    } catch (e) { /* ignore */ }
    await refreshPerm();
    if (S.rem.on && ui.perm === 'granted') await syncReminders();
  }

  async function cancelAll() {
    const LN = nativeLN();
    if (!LN) return;
    try {
      const p = await LN.getPending();
      const ids = (p.notifications || []).map(n => n.id).filter(id => id >= ID_BASE && id <= ID_MAX);
      if (ids.length) await LN.cancel({ notifications: ids.map(id => ({ id })) });
    } catch (e) { /* ignore */ }
  }

  async function syncReminders() {
    const LN = nativeLN();
    if (!LN) return;
    await cancelAll();
    if (!S.rem.on) return;
    const times = reminderTimes();
    const notifications = times.map((t, i) => ({
      id: ID_BASE + i,
      title: 'Time to drink',
      body: NOTE_BODIES[i % NOTE_BODIES.length],
      channelId: 'hydrate',
      schedule: { on: { hour: Math.floor(t / 60), minute: t % 60 }, allowWhileIdle: true },
      actionTypeId: S.rem.actions ? 'HYDRATE' : undefined,
      extra: { slot: i }
    }));
    if (notifications.length) {
      try { await LN.schedule({ notifications }); } catch (e) { toast('Could not schedule reminders'); }
    }
  }

  async function enableReminders() {
    const LN = nativeLN();
    if (!LN) { toast('Reminders work in the Android app'); return false; }
    await refreshPerm();
    if (ui.perm !== 'granted') {
      try { ui.perm = (await LN.requestPermissions()).display; } catch (e) { /* ignore */ }
    }
    if (ui.perm !== 'granted') { toast('Allow notifications in Android settings'); return false; }
    return true;
  }

  async function sendTest() {
    const LN = nativeLN();
    if (!LN) return;
    if (!(await enableReminders())) { render(); return; }
    try {
      await LN.schedule({ notifications: [{ id: ID_TEST, title: 'Health+', body: 'Test reminder. Check your Fit3.', channelId: 'hydrate', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, actionTypeId: S.rem.actions ? 'HYDRATE' : undefined }] });
      toast('Test reminder in 5 seconds');
    } catch (e) { toast('Could not send the test'); }
  }

  /* ---------------------------------------------------------------- actions */
  function doAdd(ml, ty) {
    const r = addEntry(ml, ty || S.type);
    if (!r) { toast('Enter an amount between 10 and 3000 ml'); return; }
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* ignore */ }
    render();
    const hero = $('#hero');
    if (hero && r.crossed) { hero.classList.add('pulse'); setTimeout(() => hero.classList.remove('pulse'), 1000); }
    toast('Added ' + r.en.ml + ' ml' + (r.crossed ? ' · goal reached' : ''), () => { removeEntry(r.k, r.en.id); render(); });
  }

  function copyText(txt) {
    const done = () => toast('Copied');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(done, fallback); return; }
    } catch (e) { /* fall through */ }
    fallback();
    function fallback() {
      const ta = $('#bk');
      if (ta) { ta.removeAttribute('readonly'); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Select the text and copy it'); } }
    }
  }

  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const a = el.dataset.act;
    if (a !== 'rm') ui.armed = null;
    switch (a) {
      case 'tab': {
        const t = el.dataset.tab;
        if (t === ui.tab && MAIN_TABS.includes(t)) ui.sel[t] = 0;
        ui.tab = t; ui.sweep = MAIN_TABS.includes(t);
        if (ui.tab === 'remind') { await refreshPerm(); }
        render(); $('#main').scrollTop = 0;
        if (healthTab()) hcRefresh();
        break;
      }
      case 'dnav': { const v = el.dataset.v, max = v === 'journal' ? 60 : 13; ui.sel[v] = Math.max(0, Math.min(max, (ui.sel[v] || 0) + Number(el.dataset.d))); ui.sweep = true; render(); break; }
      case 'trend-m': ui.trend.m = el.dataset.m; render(); break;
      case 'trend-n': ui.trend.n = Number(el.dataset.n); render(); break;
      case 'tag': {
        const k = el.dataset.k, t = el.dataset.t, j = S.journal[k] || { tags: [], note: '' };
        j.tags = j.tags.includes(t) ? j.tags.filter(x => x !== t) : j.tags.concat(t);
        if (j.tags.length || j.note) S.journal[k] = j; else delete S.journal[k];
        save(); render(); break;
      }
      case 'tag-new': sheetNewTag(); break;
      case 'dash-edit': sheetDash(); break;
      case 'intel': sheetIntel(); break;
      case 'intel-fb': {
        const a = IN(), id = a.top ? a.top.id : 'steady', v = el.dataset.v, k = today(), prev = S.intelVote[k];
        if (prev && prev.v === v) break;
        if (prev && S.intelFb[prev.id]) S.intelFb[prev.id][prev.v] = Math.max(0, (S.intelFb[prev.id][prev.v] || 0) - 1);
        const f = S.intelFb[id] || { up: 0, down: 0 };
        f[v] = (f[v] || 0) + 1; S.intelFb[id] = f;
        S.intelVote[k] = { v, id };
        save(); toast(v === 'up' ? 'Thanks. Health+ will show more like this.' : 'Thanks. Health+ will show this kind of finding less often.');
        ENG = null; INT = null; sheetIntel(); break;
      }
      case 'dash-move': {
        const i = Number(el.dataset.i), j = i + Number(el.dataset.d);
        if (j < 0 || j >= S.dash.length) break;
        const a = S.dash.slice(); const t = a[i]; a[i] = a[j]; a[j] = t; S.dash = a;
        save(); render(); sheetDash(); break;
      }
      case 'dash-reset': S.dash = sanitize({}).dash; save(); render(); sheetDash(); toast('Dashboard reset'); break;
      case 'tag-save': {
        const v = ($('#tg-n').value || '').trim().slice(0, 24);
        if (!v) { toast('Enter a name for the tag'); break; }
        if (!allTags().includes(v)) S.customTags.push(v);
        const k = selKey('journal'), j = S.journal[k] || { tags: [], note: '' };
        if (!j.tags.includes(v)) j.tags.push(v);
        S.journal[k] = j; save(); closeSheet(); render(); toast('Tag added'); break;
      }
      case 'add': doAdd(Number(el.dataset.ml)); break;
      case 'type': S.type = el.dataset.t; save(); render(); break;
      case 'custom': sheetCustom(); break;
      case 'custom-add': { const v = Number($('#c-ml').value); const ty = $('#c-ty').value; if (v > 0 && v <= 3000) { closeSheet(); doAdd(v, ty); } else toast('Enter an amount between 10 and 3000 ml'); break; }
      case 'undo': { const d = S.days[today()]; if (d && d.e.length) { const en = d.e[d.e.length - 1]; removeEntry(today(), en.id); render(); toast('Removed ' + en.ml + ' ml', () => { restoreEntry(today(), en); render(); }); } break; }
      case 'rm': {
        if (ui.armed === el.dataset.id) {
          const en = removeEntry(el.dataset.k, el.dataset.id); ui.armed = null; render();
          if (en) toast('Entry deleted', () => { restoreEntry(el.dataset.k, en); render(); });
        } else {
          ui.armed = el.dataset.id; render();
          const id = el.dataset.id; setTimeout(() => { if (ui.armed === id) { ui.armed = null; if (!ui.sheet) render(); } }, 3000);
        }
        break;
      }
      case 'toast-undo': if (toastUndo) { const f = toastUndo; toastUndo = null; f(); $('#toast').classList.remove('show'); } break;
      case 'range': ui.range = Number(el.dataset.n); render(); break;
      case 'day': sheetDay(el.dataset.k); break;
      case 'sheet-rm': { const k = el.dataset.k; const en = removeEntry(k, el.dataset.id); sheetDay(k); render(); if (en) toast('Entry deleted', () => { restoreEntry(k, en); render(); }); break; }
      case 'day-add': {
        const k = el.dataset.k, v = Number($('#d-ml').value), ty = $('#d-ty').value, tm = $('#d-tm').value || '12:00';
        if (!(v > 0 && v <= 3000)) { toast('Enter an amount between 10 and 3000 ml'); break; }
        const dt = parseKey(k); dt.setHours(Math.floor(toMin(tm) / 60), toMin(tm) % 60, 0, 0);
        addEntry(v, ty, { k, t: dt.getTime() }); sheetDay(k); render(); toast('Added ' + v + ' ml'); break;
      }
      case 'close': closeSheet(); break;
      case 'goal': {
        const g = Math.max(1000, Math.min(6000, S.goal + Number(el.dataset.d)));
        S.goal = g; const d = S.days[today()]; if (d) d.g = g; save(); render(); break;
      }
      case 'theme': S.theme = el.dataset.t; save(); applyTheme(); render(); break;
      case 'export': sheetBackup('export'); break;
      case 'import': sheetBackup('import'); break;
      case 'copy': copyText($('#bk').value); break;
      case 'restore': {
        try {
          const o = JSON.parse($('#bk').value.trim());
          if (!o || typeof o !== 'object' || typeof o.days !== 'object') throw new Error('bad');
          S = sanitize(o); save(); closeSheet(); applyTheme(); render(); toast('Backup restored'); syncReminders();
        } catch (err) { toast('That is not a valid backup'); }
        break;
      }
      case 'reset': {
        if (el.dataset.sure) {
          S = sanitize({}); save(); await cancelAll(); applyTheme(); render(); toast('All data erased');
        } else {
          el.dataset.sure = '1'; el.textContent = 'Tap again to erase everything';
          setTimeout(() => { if (el.isConnected) { delete el.dataset.sure; el.textContent = 'Erase all data'; } }, 3500);
        }
        break;
      }
      case 'test': sendTest(); break;
      case 'hc-connect': {
        const b = HCB();
        if (!b) break;
        try { const r = await b.requestAccess(); ui.hc.status = r.status || 'available'; ui.hc.granted = !!r.granted; } catch (err) { ui.hc.error = (err && err.message) || 'Could not open Health Connect'; }
        if (ui.hc.granted) { await hcRefresh({ force: true }); } else { render(); if (!ui.hc.error) toast('Allow steps, exercise, sleep, heart rate and blood oxygen to see your scores'); }
        break;
      }
      case 'hc-refresh': hcRefresh({ force: true }); break;
      case 'hc-recheck': await hcStatus(); render(); break;
      case 'hc-summary': sheetSummary(); break;
      case 'hc-manage': { const b = HCB(); if (b) { try { await b.openSettings(); } catch (err) { toast('Open Health Connect from your phone settings'); } } break; }
      case 'install-help': sheetInstall(); break;
      case 'install-dismiss': dismissHint(); render(); break;
      case 'pin': {
        const bridge = HB();
        if (!bridge) { toast('Widgets work in the Android app'); break; }
        try {
          const r = await bridge.pinWidget({ kind: el.dataset.kind });
          toast(r && r.requested ? 'Confirm on your home screen' : 'Touch and hold the home screen, then tap Widgets');
        } catch (err) { toast('Touch and hold the home screen, then tap Widgets'); }
        break;
      }
      case 'exact': { const LN = nativeLN(); try { await LN.changeExactNotificationSetting(); } catch (err) { /* ignore */ } break; }
      default: break;
    }
  });

  document.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.bonus) {
      const d = day(today(), true); d[el.dataset.bonus] = el.checked; save(); render(); return;
    }
    const s = el.dataset.set;
    if (!s) return;
    switch (s) {
      case 'rem-on':
        if (el.checked) {
          const ok = await enableReminders();
          S.rem.on = ok; save();
          if (ok) await syncReminders();
        } else { S.rem.on = false; save(); await cancelAll(); }
        render(); break;
      case 'rem-start': case 'rem-end': {
        if (!/^\d{2}:\d{2}$/.test(el.value)) { render(); break; }
        S.rem[s === 'rem-start' ? 'start' : 'end'] = el.value; save();
        if (S.rem.on) await syncReminders();
        render(); break;
      }
      case 'rem-every': S.rem.every = Number(el.value); save(); if (S.rem.on) await syncReminders(); render(); break;
      case 'rem-actions': S.rem.actions = el.checked; save(); if (S.rem.on) await syncReminders(); render(); break;
      case 'bonus': S.bonus = Number(el.value); save(); render(); break;
      case 'hcfg': {
        const k = el.dataset.k, probe = JSON.parse(JSON.stringify(S.health));
        const raw = k === 'bedtime' || k === 'sex' ? el.value : (el.value === '' && k === 'age' ? null : Number(el.value));
        probe[k] = raw;
        const clean = sanitize({ health: probe }).health;
        const ok = k === 'bedtime' || k === 'sex' ? clean[k] === raw : raw === null ? true : Math.abs(clean[k] - raw) < 0.51;
        if (k === 'age' && raw === null) clean.age = null;
        if (ok) S.health = clean; else toast('That value is outside the allowed range');
        save(); render(); break;
      }
      case 'dash-on': {
        const i = Number(el.dataset.i);
        if (S.dash[i]) { S.dash[i].on = el.checked; save(); render(); }
        break;
      }
      case 'jnote': {
        const k = el.dataset.k, j = S.journal[k] || { tags: [], note: '' };
        j.note = el.value.slice(0, 1000);
        if (j.tags.length || j.note) S.journal[k] = j; else delete S.journal[k];
        save(); toast('Note saved'); break;
      }
      case 'wml': S.widgetMl = Number(el.value); save(); render(); break;
      case 'elec': { const v = Math.round(Number(el.value)); S.elec = Number.isFinite(v) && v >= 0 && v <= 4000 ? v : S.elec; save(); render(); break; }
      case 'preset': {
        const v = Math.round(Number(el.value)), i = Number(el.dataset.i);
        if (Number.isFinite(v) && v >= 25 && v <= 2000) { S.presets[i] = v; save(); } else toast('Sizes must be 25 to 2000 ml');
        render(); break;
      }
      default: break;
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target && e.target.id === 'c-ml') { e.preventDefault(); const b = document.querySelector('[data-act="custom-add"]'); if (b) b.click(); }
    if (e.key === 'Escape' && ui.sheet) closeSheet();
  });

  /* ------------------------------------------------------------------ boot */
  function applyTheme() { document.documentElement.setAttribute('data-theme', 'dark'); }

  let currentDay = today();
  function tick() {
    if (ui.sheet) return;
    const t = today();
    if (t !== currentDay) { currentDay = t; lastPct = 0; render(); return; }
    if (ui.tab === 'today' || ui.tab === 'home' || ui.tab === 'act') render();
  }
  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') { await widgetPull(); await refreshPerm(); tick(); if (ui.tab === 'remind' && !ui.sheet) render(); if (healthTab() && !ui.sheet) hcRefresh(); await takeWidgetTab(); }
  });

  applyTheme();
  render();
  setupNative().then(() => { if (ui.tab === 'remind') render(); });
  widgetPull();
  hcRefresh();
  takeWidgetTab();
  if (!isNative() && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ }); });
  }

  // Small hook for automated tests.
  window.__hydrate = { get state() { return S; }, get ui() { return ui; }, dayTotal, dayGoal, streak, pace, reminderTimes, syncReminders };
})();
