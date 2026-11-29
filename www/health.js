/* Hydrate+ health score engine. Pure functions, no DOM, so it can be tested on its own.

   The score is a transparent wellness composite, not a medical measure.
   Each day is scored 0-100 from up to four components, then the headline is the mean of the last 7 completed days.

     Hydration  water logged vs that day's goal
     Activity   60% steps vs goal, 40% exercise minutes over the trailing 7 days vs the weekly goal
     Sleep      70% asleep time vs target, 30% bedtime vs target bedtime
     Vitals     60% resting heart rate vs your own recent baseline, 40% average blood oxygen

   Components with no data are left out and the remaining weights are rescaled. */
(function (root) {
  'use strict';

  const DEFAULTS = { stepGoal: 8000, exMinWeek: 300, sleepH: 7.5, bedtime: '23:00', w: { hyd: 25, act: 25, sleep: 30, vit: 20 } };
  const COMP_NAMES = { hyd: 'Hydration', act: 'Activity', sleep: 'Sleep', vit: 'Vitals' };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const median = a => {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); const t = new Date(y, m - 1, d); t.setDate(t.getDate() + n); return keyOf(t); };
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };

  function cfgOf(c) {
    const d = DEFAULTS;
    c = c || {};
    const w = Object.assign({}, d.w, c.w || {});
    return {
      stepGoal: isNum(c.stepGoal) && c.stepGoal > 0 ? c.stepGoal : d.stepGoal,
      exMinWeek: isNum(c.exMinWeek) && c.exMinWeek > 0 ? c.exMinWeek : d.exMinWeek,
      sleepH: isNum(c.sleepH) && c.sleepH > 0 ? c.sleepH : d.sleepH,
      bedtime: /^\d{2}:\d{2}$/.test(c.bedtime) ? c.bedtime : d.bedtime,
      w: { hyd: Math.max(0, +w.hyd || 0), act: Math.max(0, +w.act || 0), sleep: Math.max(0, +w.sleep || 0), vit: Math.max(0, +w.vit || 0) }
    };
  }

  /* ---------------------------------------------------------- component scores */
  function hydScore(water) {
    if (!water || !(water.total > 0) || !(water.goal > 0)) return null;
    return clamp((water.total / water.goal) * 100, 0, 100);
  }

  function activityScore(day, trailingEx, cfg) {
    const parts = [];
    if (day && isNum(day.steps)) parts.push([0.6, clamp((day.steps / cfg.stepGoal) * 100, 0, 100)]);
    if (isNum(trailingEx)) parts.push([0.4, clamp((trailingEx / cfg.exMinWeek) * 100, 0, 100)]);
    return weighted(parts);
  }

  function sleepScore(day, cfg) {
    if (!day || !isNum(day.sleepMin) || day.sleepMin <= 0) return null;
    const h = day.sleepMin / 60;
    let dur = clamp(100 - (cfg.sleepH - h) * 25, 0, 100);
    if (h > cfg.sleepH + 2) dur = Math.max(70, 100 - (h - cfg.sleepH - 2) * 10);
    const parts = [[0.7, dur]];
    if (isNum(day.sleepStartMs)) {
      const d = new Date(day.sleepStartMs);
      const noonBased = m => (m - 12 * 60 + 1440) % 1440;
      const late = noonBased(d.getHours() * 60 + d.getMinutes()) - noonBased(toMin(cfg.bedtime));
      parts.push([0.3, late <= 0 ? 100 : clamp(100 - (late / 180) * 100, 0, 100)]);
    }
    return weighted(parts);
  }

  function vitalsScore(day, baseRhr) {
    const parts = [];
    if (day && isNum(day.restHr) && isNum(baseRhr)) parts.push([0.6, clamp(100 - ((day.restHr - baseRhr - 2) / 12) * 100, 0, 100)]);
    if (day && isNum(day.spo2Avg)) parts.push([0.4, clamp(((day.spo2Avg - 90) / 7) * 100, 0, 100)]);
    return weighted(parts);
  }

  function weighted(parts) {
    if (!parts.length) return null;
    const tw = parts.reduce((a, p) => a + p[0], 0);
    return parts.reduce((a, p) => a + p[0] * p[1], 0) / tw;
  }

  /* ------------------------------------------------------------------- engine */
  /**
   * @param {Array} hcDays   [{date:'YYYY-MM-DD', steps, exMin, sleepMin, sleepStartMs, restHr, spo2Avg, spo2Min, ...}]
   * @param {Function} waterFn  date => {total, goal}
   * @param {Object} config  targets and weights (see DEFAULTS)
   * @param {string} todayKey
   */
  function compute(hcDays, waterFn, config, todayKey) {
    const cfg = cfgOf(config);
    const map = {};
    (hcDays || []).forEach(d => { if (d && d.date) map[d.date] = d; });
    const water = typeof waterFn === 'function' ? waterFn : () => null;

    const days = [];
    for (let i = 7; i >= 1; i--) days.push(addDays(todayKey, -i));

    const baseline = k => {
      const vals = [];
      for (let i = 1; i <= 14; i++) { const d = map[addDays(k, -i)]; if (d && isNum(d.restHr)) vals.push(d.restHr); }
      return vals.length >= 4 ? median(vals) : null;
    };
    const trailing = k => {
      let sum = 0, any = false;
      for (let i = 0; i < 7; i++) { const d = map[addDays(k, -i)]; if (d && isNum(d.exMin)) { sum += d.exMin; any = true; } }
      return any ? sum : null;
    };

    const daily = days.map(k => {
      const d = map[k];
      const base = baseline(k);
      const parts = {
        hyd: hydScore(water(k)),
        act: activityScore(d, trailing(k), cfg),
        sleep: sleepScore(d, cfg),
        vit: vitalsScore(d, base)
      };
      let num = 0, den = 0, n = 0;
      Object.keys(parts).forEach(c => {
        if (parts[c] !== null && cfg.w[c] > 0) { num += parts[c] * cfg.w[c]; den += cfg.w[c]; n++; }
      });
      return { date: k, parts, base, score: n >= 2 && den > 0 ? num / den : null };
    });

    const scored = daily.filter(x => x.score !== null);
    const headline = scored.length >= 3 ? Math.round(mean(scored.map(x => x.score))) : null;

    const comps = {};
    Object.keys(COMP_NAMES).forEach(c => {
      const vals = daily.map(x => x.parts[c]).filter(v => v !== null);
      comps[c] = { name: COMP_NAMES[c], score: vals.length ? Math.round(mean(vals)) : null, days: vals.length, weight: cfg.w[c] };
    });

    const avg = f => { const v = days.map(k => f(map[k], k)).filter(isNum); return v.length ? mean(v) : null; };
    const readings = {
      water: avg((d, k) => { const w = water(k); return w && w.total > 0 ? w.total : null; }),
      steps: avg(d => (d ? d.steps : null)),
      exMinWeek: trailing(addDays(todayKey, -1)),
      sleepH: avg(d => (d && d.sleepMin > 0 ? d.sleepMin / 60 : null)),
      restHr: avg(d => (d ? d.restHr : null)),
      baseHr: baseline(addDays(todayKey, -1)),
      spo2: avg(d => (d ? d.spo2Avg : null)),
      spo2Min: (() => { const v = days.map(k => map[k] && map[k].spo2Min).filter(isNum); return v.length ? Math.min.apply(null, v) : null; })()
    };

    return {
      cfg, headline, label: labelOf(headline), yesterday: daily[daily.length - 1].score === null ? null : Math.round(daily[daily.length - 1].score),
      daily, comps, readings, daysScored: scored.length,
      insights: insights(comps, readings, cfg), flags: flags(map, daily, readings, todayKey)
    };
  }

  function labelOf(s) {
    if (s === null || s === undefined) return 'Building your score';
    if (s >= 85) return 'Excellent';
    if (s >= 70) return 'Good';
    if (s >= 50) return 'Fair';
    return 'Needs attention';
  }

  const f1 = n => (Math.round(n * 10) / 10).toString();
  const fk = n => Math.round(n).toLocaleString('en-US');

  function insights(comps, r, cfg) {
    const out = [];
    const order = Object.keys(comps).filter(c => comps[c].score !== null && comps[c].weight > 0 && comps[c].score < 80).sort((a, b) => comps[a].score - comps[b].score);
    order.slice(0, 2).forEach(c => {
      if (c === 'sleep' && r.sleepH !== null) out.push('Sleep averaged ' + f1(r.sleepH) + ' h against your ' + f1(cfg.sleepH) + ' h target. An earlier bedtime is the quickest win.');
      if (c === 'act') out.push((r.steps !== null ? 'Steps averaged ' + fk(r.steps) + ' against ' + fk(cfg.stepGoal) + '. ' : '') + 'A 20 minute walk after a meal closes most of the gap.');
      if (c === 'hyd' && r.water !== null) out.push('Water averaged ' + f1(r.water / 1000) + ' L on days you logged it. Front-load drinks earlier in the day.');
      if (c === 'vit') out.push('Resting heart rate or blood oxygen was off your usual range on some days. Poor sleep, heat and low fluids all raise it.');
    });
    return out;
  }

  function flags(map, daily, r, todayKey) {
    const out = [];
    if (isNum(r.spo2Min) && r.spo2Min < 92) out.push('A blood oxygen reading of ' + Math.round(r.spo2Min) + '% was recorded this week. Wrist sensors can misread, but if you feel breathless or faint, get checked.');
    const latest = Object.keys(map).sort().filter(k => k <= todayKey).map(k => map[k]).filter(d => isNum(d.restHr)).pop();
    const base = daily.length ? daily[daily.length - 1].base : null;
    if (latest && isNum(base) && latest.restHr > base + 15) out.push('Your latest resting heart rate (' + Math.round(latest.restHr) + ') is well above your usual ' + Math.round(base) + '. Rest, drink water, and see a doctor if it persists or you feel unwell.');
    return out;
  }

  /** Plain-text weekly summary for sharing or copying. */
  function summaryText(res, todayKey) {
    const lines = ['Hydrate+ health summary (week to ' + addDays(todayKey, -1) + ')'];
    lines.push('Score: ' + (res.headline === null ? 'not enough data yet' : res.headline + '/100 (' + res.label + ')'));
    Object.keys(res.comps).forEach(c => { const x = res.comps[c]; if (x.score !== null) lines.push('- ' + x.name + ': ' + x.score + '/100 (' + x.days + ' days)'); });
    const r = res.readings;
    if (r.steps !== null) lines.push('Average steps: ' + fk(r.steps));
    if (r.sleepH !== null) lines.push('Average sleep: ' + f1(r.sleepH) + ' h');
    if (r.restHr !== null) lines.push('Average resting heart rate: ' + Math.round(r.restHr) + ' bpm');
    if (r.spo2 !== null) lines.push('Average blood oxygen: ' + Math.round(r.spo2) + '%');
    if (r.water !== null) lines.push('Average water (logged days): ' + f1(r.water / 1000) + ' L');
    lines.push('Wellness composite from a fitness tracker. Not a medical measurement.');
    return lines.join('\n');
  }

  root.HydrateHealth = { DEFAULTS, COMP_NAMES, cfgOf, compute, labelOf, summaryText, hydScore, activityScore, sleepScore, vitalsScore, addDays, keyOf };
})(typeof window !== 'undefined' ? window : globalThis);
