/* Health+ score engine. Pure functions, no DOM, so it can be tested on its own.

   Three daily scores, each 0-100 and built from contributors that are also 0-100:
     Sleep      total sleep, efficiency, restfulness, REM, deep, latency, timing
     Readiness  resting heart rate, HRV balance (if shared), recovery index, previous night,
                sleep balance, previous day activity, activity balance, blood oxygen, hydration
     Activity   stay active, move every hour, meet daily targets, training frequency,
                training volume, recovery time
   Contributors without data are left out and the remaining weights are rescaled.
   These are wellness estimates from a wrist band, not medical measurements. */
(function (root) {
  'use strict';

  const DEFAULTS = { stepGoal: 8000, exMinWeek: 300, sleepH: 7.5, bedtime: '23:00', age: null, sex: '' };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const median = a => {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))); };
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); const t = new Date(y, m - 1, d); t.setDate(t.getDate() + n); return keyOf(t); };
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
  /** minutes after 18:00, so evening and after-midnight times sort correctly */
  const eveMin = ms => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes() - 18 * 60 + 1440) % 1440; };
  const fromEve = m => { const t = (Math.round(m) + 18 * 60) % 1440; return pad(Math.floor(t / 60)) + ':' + pad(t % 60); };

  function cfgOf(c) {
    c = c || {};
    const d = DEFAULTS;
    return {
      stepGoal: isNum(c.stepGoal) && c.stepGoal > 0 ? c.stepGoal : d.stepGoal,
      exMinWeek: isNum(c.exMinWeek) && c.exMinWeek > 0 ? c.exMinWeek : d.exMinWeek,
      sleepH: isNum(c.sleepH) && c.sleepH > 0 ? c.sleepH : d.sleepH,
      bedtime: /^\d{2}:\d{2}$/.test(c.bedtime) ? c.bedtime : d.bedtime,
      age: isNum(c.age) && c.age >= 13 && c.age <= 100 ? c.age : null,
      sex: c.sex === 'm' || c.sex === 'f' ? c.sex : ''
    };
  }

  function bandOf(s) {
    if (!isNum(s)) return 'na';
    return s >= 85 ? 'optimal' : s >= 70 ? 'good' : s >= 60 ? 'fair' : 'low';
  }
  const LABELS = { optimal: 'Optimal', good: 'Good', fair: 'Fair', low: 'Pay attention', na: 'No data' };
  const labelOf = s => LABELS[bandOf(s)];

  function weighted(c, W) {
    let num = 0, den = 0;
    Object.keys(W).forEach(k => { if (isNum(c[k])) { num += c[k] * W[k]; den += W[k]; } });
    return den > 0 ? num / den : null;
  }

  /* --------------------------------------------------------------- sleep */
  const SLEEP_W = { total: 35, efficiency: 10, restfulness: 10, rem: 10, deep: 10, latency: 10, timing: 15 };
  const SLEEP_N = { total: 'Total sleep', efficiency: 'Efficiency', restfulness: 'Restfulness', rem: 'REM sleep', deep: 'Deep sleep', latency: 'Latency', timing: 'Timing' };

  function sleepScore(d, cfg) {
    if (!d || !isNum(d.sleepMin) || d.sleepMin < 60) return null;
    const h = d.sleepMin / 60, need = cfg.sleepH, c = {};
    c.total = h >= need ? (h > need + 2.5 ? clamp(100 - (h - need - 2.5) * 15, 60, 100) : 100) : clamp(100 - (need - h) * 22, 0, 100);
    const main = isNum(d.mainSleepMin) ? d.mainSleepMin : d.sleepMin;
    if (isNum(d.inBedMin) && d.inBedMin > 0) c.efficiency = clamp(((main / d.inBedMin) * 100 - 65) / (88 - 65) * 100, 0, 100);
    if (d.stagesOk) {
      c.restfulness = clamp(100 - Math.max(0, (d.awakeCount || 0) - 2) * 8 - Math.max(0, (d.awakeMin || 0) - 15) * 1.2, 0, 100);
      c.rem = clamp((d.remMin || 0) / (main * 0.21) * 100, 0, 100);
      c.deep = clamp((d.deepMin || 0) / (main * 0.15) * 100, 0, 100);
    }
    if (isNum(d.latencyMin)) { const l = d.latencyMin; c.latency = l < 5 ? 70 + l * 6 : l <= 20 ? 100 : clamp(100 - (l - 20) * 2.5, 0, 100); }
    if (isNum(d.sleepStartMs) && isNum(d.sleepEndMs)) {
      const mid = (eveMin(d.sleepStartMs) + (d.sleepEndMs - d.sleepStartMs) / 120000);
      const ideal = toMinEve(cfg.bedtime) + need * 30;
      c.timing = clamp(100 - Math.max(0, Math.abs(mid - ideal) - 30) / 150 * 100, 0, 100);
    }
    return { score: weighted(c, SLEEP_W), c };
  }
  const toMinEve = s => (toMin(s) - 18 * 60 + 1440) % 1440;

  /* ----------------------------------------------------------- readiness */
  const READY_W = { rhr: 20, hrv: 15, recovery: 10, night: 20, sleepBal: 15, prevDay: 10, actBal: 10, spo2: 5, hydration: 5 };
  const READY_N = { rhr: 'Resting heart rate', hrv: 'HRV balance', recovery: 'Recovery index', night: 'Previous night', sleepBal: 'Sleep balance', prevDay: 'Previous day activity', actBal: 'Activity balance', spo2: 'Blood oxygen', hydration: 'Hydration' };

  function stepRatioScore(r) {
    if (!isNum(r)) return null;
    if (r < 0.6) return clamp(40 + (r / 0.6) * 55, 0, 100);
    if (r <= 1.6) return 100;
    return clamp(100 - (r - 1.6) * 60, 45, 100);
  }

  /* ------------------------------------------------------------ activity */
  const ACT_W = { stayActive: 15, moveHourly: 10, targets: 30, trainFreq: 15, trainVol: 15, recoveryTime: 15 };
  const ACT_N = { stayActive: 'Stay active', moveHourly: 'Move every hour', targets: 'Meet daily targets', trainFreq: 'Training frequency', trainVol: 'Training volume', recoveryTime: 'Recovery time' };
  const WAKE_FROM = 8, WAKE_TO = 22; // waking hours checked for movement: 08:00 to 21:59

  function hourStats(d, isToday, nowHour) {
    if (!d || !Array.isArray(d.stepsHourly) || d.stepsHourly.length !== 24) return null;
    const last = isToday ? Math.min(WAKE_TO, nowHour) : WAKE_TO;
    let checked = 0, sedentary = 0, active = 0;
    for (let h = WAKE_FROM; h < last; h++) {
      checked++;
      const v = d.stepsHourly[h] || 0;
      if (v < 100) sedentary++;
      if (v >= 250) active++;
    }
    return { checked, sedentary, active, alerts: Math.max(0, sedentary - 1) };
  }

  /* -------------------------------------------------------------- engine */
  /**
   * @param {Object} cache   { days: [{date, ...}], workouts: [...], vo2: [[ms, v]] }
   * @param {Function} water date => {total, goal} | null
   * @param {Object} config  targets and profile
   * @param {string} todayKey
   * @param {Object} [opts]  { tags: {date: [tag]}, nowHour }
   */
  function compute(cache, water, config, todayKey, opts) {
    const cfg = cfgOf(config);
    opts = opts || {};
    const nowHour = isNum(opts.nowHour) ? opts.nowHour : new Date().getHours();
    const map = {};
    ((cache && cache.days) || []).forEach(d => { if (d && d.date) map[d.date] = d; });
    const W = typeof water === 'function' ? water : () => null;
    const memo = {};

    const baseline = (k, field, n, min) => {
      const vals = [];
      for (let i = 1; i <= n; i++) { const d = map[addDays(k, -i)]; if (d && isNum(d[field])) vals.push(d[field]); }
      return vals.length >= min ? median(vals) : null;
    };
    const sum7 = (k, f) => { let s = 0, any = false; for (let i = 0; i < 7; i++) { const d = map[addDays(k, -i)]; if (d && isNum(d[f])) { s += d[f]; any = true; } } return any ? s : null; };

    function sleepFor(k) {
      const key = 's' + k;
      if (!(key in memo)) memo[key] = sleepScore(map[k], cfg);
      return memo[key];
    }

    function activityFor(k) {
      const key = 'a' + k;
      if (key in memo) return memo[key];
      const d = map[k], isToday = k === todayKey, c = {}, info = {};
      const hs = hourStats(d, isToday, nowHour);
      if (hs && hs.checked >= 3) {
        c.stayActive = clamp(100 - Math.max(0, hs.sedentary - Math.round(hs.checked * 0.3)) * 12, 0, 100);
        c.moveHourly = clamp(hs.active / Math.max(1, hs.checked * 0.7) * 100, 0, 100);
        Object.assign(info, hs);
      }
      const todayPart = d && isNum(d.steps) ? clamp(d.steps / cfg.stepGoal * 100, 0, 100) : null;
      let met = 0, seen = 0;
      for (let i = 1; i <= 6; i++) { const x = map[addDays(k, -i)]; if (x && isNum(x.steps)) { seen++; if (x.steps >= cfg.stepGoal) met++; } }
      const weekPart = seen >= 2 ? clamp((met / seen) / 0.7 * 100, 0, 100) : null;
      if (todayPart !== null || weekPart !== null) c.targets = weighted({ a: todayPart, b: weekPart }, { a: 1, b: 1 });
      let trainDays = 0, restDays = 0, exSeen = 0;
      for (let i = 0; i < 7; i++) {
        const x = map[addDays(k, -i)];
        if (!x || !(isNum(x.exMin) || isNum(x.steps))) continue;
        exSeen++;
        if ((x.exMin || 0) >= 20) trainDays++; else if (!isNum(x.steps) || x.steps < cfg.stepGoal * 1.5) restDays++;
      }
      if (exSeen >= 3) {
        c.trainFreq = clamp(trainDays / 3 * 100, 0, 100);
        const vol = sum7(k, 'exMin');
        if (vol !== null) c.trainVol = clamp(vol / cfg.exMinWeek * 100, 0, 100);
        c.recoveryTime = restDays >= 1 ? 100 : 55;
        info.trainDays = trainDays; info.restDays = restDays; info.exWeek = vol;
      }
      const score = (d && (isNum(d.steps) || hs)) ? weighted(c, ACT_W) : null;
      memo[key] = score === null ? null : { score, c, info };
      return memo[key];
    }

    function readinessFor(k) {
      const key = 'r' + k;
      if (key in memo) return memo[key];
      const d = map[k], c = {}, info = {};
      const baseHr = baseline(k, 'restHr', 14, 4);
      if (d && isNum(d.restHr) && isNum(baseHr)) {
        const diff = d.restHr - baseHr;
        c.rhr = diff <= 1 ? 100 : clamp(100 - (diff - 1) * 9, 0, 100);
        info.restHr = d.restHr; info.baseHr = baseHr;
      }
      const baseHrv = baseline(k, 'hrv', 14, 4);
      if (d && isNum(d.hrv) && isNum(baseHrv)) {
        const r = d.hrv / baseHrv;
        c.hrv = r >= 1 ? 100 : clamp(100 - (1 - r) * 250, 0, 100);
        info.hrv = d.hrv; info.baseHrv = baseHrv;
      }
      if (d && isNum(d.sleepHrLowMs) && isNum(d.sleepStartMs) && isNum(d.sleepEndMs) && d.sleepEndMs > d.sleepStartMs) {
        const pos = (d.sleepHrLowMs - d.sleepStartMs) / (d.sleepEndMs - d.sleepStartMs);
        c.recovery = pos <= 0.5 ? 100 : clamp(100 - (pos - 0.5) * 180, 0, 100);
        info.lowPos = pos;
      }
      const sl = sleepFor(k);
      if (sl) c.night = sl.score;
      const hrs = [];
      for (let i = 0; i < 14; i++) { const x = map[addDays(k, -i)]; if (x && isNum(x.sleepMin) && x.sleepMin >= 60) hrs.push(x.sleepMin / 60); }
      if (hrs.length >= 3) { const r = mean(hrs) / cfg.sleepH; c.sleepBal = r >= 0.97 ? 100 : clamp(100 - (0.97 - r) * 330, 0, 100); info.sleepAvg = mean(hrs); }
      const y = map[addDays(k, -1)];
      if (y && isNum(y.steps)) { c.prevDay = stepRatioScore(y.steps / cfg.stepGoal); info.prevSteps = y.steps; }
      const st = [];
      for (let i = 1; i <= 14; i++) { const x = map[addDays(k, -i)]; if (x && isNum(x.steps)) st.push(x.steps); }
      if (st.length >= 4) { const r = mean(st) / cfg.stepGoal; c.actBal = r < 0.7 ? clamp(40 + r / 0.7 * 60, 0, 100) : r <= 1.5 ? 100 : clamp(100 - (r - 1.5) * 50, 50, 100); info.stepAvg = mean(st); }
      if (d && isNum(d.spo2Avg)) { c.spo2 = clamp((d.spo2Avg - 90) / 6 * 100, 0, 100); info.spo2 = d.spo2Avg; }
      const w = W(addDays(k, -1));
      if (w && w.total > 0 && w.goal > 0) { c.hydration = clamp(w.total / w.goal * 100, 0, 100); info.water = w.total; info.waterGoal = w.goal; }
      const core = isNum(c.rhr) || isNum(c.night);
      const n = Object.keys(c).filter(x => isNum(c[x])).length;
      memo[key] = core && n >= 2 ? { score: weighted(c, READY_W), c, info } : null;
      return memo[key];
    }

    const round = r => (r ? { score: Math.round(r.score), c: Object.fromEntries(Object.entries(r.c).map(([a, b]) => [a, isNum(b) ? Math.round(b) : null])), info: r.info || {} } : null);
    const dayScores = k => ({ date: k, ready: round(readinessFor(k)), sleep: round(sleepFor(k)), act: round(activityFor(k)) });

    return {
      cfg, map,
      day: dayScores,
      today: dayScores(todayKey),
      series: (metric, n) => series(map, metric, n, todayKey, dayScores, W),
      sleepDebt: () => sleepDebt(map, cfg, todayKey),
      idealBedtime: () => idealBedtime(map, cfg, todayKey, k => sleepFor(k)),
      bedtimeConsistency: () => bedtimeConsistency(map, todayKey),
      tagEffects: tags => tagEffects(tags || opts.tags || {}, todayKey, dayScores),
      insight: k => insight(dayScores(k || todayKey), map, cfg, k || todayKey),
      vo2: () => vo2Info(cache, cfg),
      workouts: (from, to) => ((cache && cache.workouts) || []).filter(w => { const k = keyOf(new Date(w.startMs)); return k >= from && k <= to; }).sort((a, b) => b.startMs - a.startMs),
      hourStats: k => hourStats(map[k], k === todayKey, nowHour)
    };
  }

  /* ------------------------------------------------------------- extras */
  function series(map, metric, n, todayKey, dayScores, W) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const k = addDays(todayKey, -i), d = map[k];
      let v = null;
      if (metric === 'ready' || metric === 'sleep' || metric === 'act') { const s = dayScores(k)[metric]; v = s ? s.score : null; }
      else if (metric === 'sleepH') v = d && d.sleepMin >= 60 ? d.sleepMin / 60 : null;
      else if (metric === 'water') { const w = W(k); v = w && w.total > 0 ? w.total / 1000 : null; }
      else if (metric === 'bedtime') v = d && isNum(d.sleepStartMs) ? eveMin(d.sleepStartMs) : null;
      else v = d && isNum(d[metric]) ? d[metric] : null;
      out.push({ date: k, v });
    }
    return out;
  }

  function sleepDebt(map, cfg, todayKey) {
    let debt = 0, nights = 0;
    for (let i = 0; i < 14; i++) {
      const d = map[addDays(todayKey, -i)];
      if (!d || !isNum(d.sleepMin) || d.sleepMin < 60) continue;
      nights++;
      const w = i < 7 ? 1 : 0.5; // recent nights count more
      debt += Math.max(0, cfg.sleepH - d.sleepMin / 60) * w;
    }
    if (nights < 3) return null;
    const h = Math.round(debt * 10) / 10;
    return { hours: h, nights, level: h < 1 ? 'None' : h < 3 ? 'Low' : h < 6 ? 'Moderate' : 'High' };
  }

  function idealBedtime(map, cfg, todayKey, sleepFor) {
    const good = [];
    for (let i = 0; i < 60; i++) {
      const k = addDays(todayKey, -i), d = map[k];
      if (!d || !isNum(d.sleepStartMs)) continue;
      const s = sleepFor(k);
      if (s && s.score >= 80) good.push(eveMin(d.sleepStartMs));
    }
    if (good.length >= 4) {
      const m = median(good);
      const r5 = Math.round(m / 5) * 5;
      return { from: fromEve(r5 - 30), to: fromEve(r5 + 30), basis: 'good', nights: good.length };
    }
    const t = toMinEve(cfg.bedtime);
    return { from: fromEve(t - 30), to: fromEve(t + 30), basis: 'target', nights: good.length };
  }

  function bedtimeConsistency(map, todayKey) {
    const v = [];
    for (let i = 0; i < 14; i++) { const d = map[addDays(todayKey, -i)]; if (d && isNum(d.sleepStartMs)) v.push(eveMin(d.sleepStartMs)); }
    const s = sd(v);
    if (s === null || v.length < 4) return null;
    return { sdMin: Math.round(s), level: s <= 30 ? 'Consistent' : s <= 60 ? 'Somewhat irregular' : 'Irregular', avg: fromEve(mean(v)) };
  }

  /** Effect of each tag on the next day's sleep and readiness scores. */
  function tagEffects(tags, todayKey, dayScores) {
    const all = {};
    Object.keys(tags || {}).forEach(k => (tags[k] || []).forEach(t => { all[t] = true; }));
    const out = [];
    Object.keys(all).forEach(t => {
      const withS = [], without = [], withR = [], withoutR = [];
      for (let i = 1; i <= 90; i++) {
        const k = addDays(todayKey, -i), next = addDays(k, 1), s = dayScores(next);
        const has = (tags[k] || []).includes(t);
        if (s.sleep) (has ? withS : without).push(s.sleep.score);
        if (s.ready) (has ? withR : withoutR).push(s.ready.score);
      }
      if (withS.length >= 3 && without.length >= 3) {
        const ds = Math.round(mean(withS) - mean(without));
        const dr = withR.length >= 3 && withoutR.length >= 3 ? Math.round(mean(withR) - mean(withoutR)) : null;
        out.push({ tag: t, n: withS.length, sleep: ds, ready: dr });
      }
    });
    return out.sort((a, b) => Math.abs(b.sleep) - Math.abs(a.sleep));
  }

  const VO2_TABLE = { m: [[29, 52, 46, 42], [39, 50, 44, 40], [49, 48, 42, 37], [59, 45, 39, 34], [200, 42, 36, 31]] };
  function vo2Info(cache, cfg) {
    const v = ((cache && cache.vo2) || []).filter(x => Array.isArray(x) && isNum(x[1])).sort((a, b) => a[0] - b[0]);
    if (!v.length) return null;
    const last = v[v.length - 1];
    let level = null;
    if (cfg.age && cfg.sex) {
      const row = VO2_TABLE.m.find(r => cfg.age <= r[0]);
      const adj = cfg.sex === 'f' ? 7 : 0;
      level = last[1] >= row[1] - adj ? 'Excellent' : last[1] >= row[2] - adj ? 'Good' : last[1] >= row[3] - adj ? 'Fair' : 'Low';
    }
    return { value: last[1], ms: last[0], level, history: v };
  }

  function insight(sc, map, cfg, k) {
    const r = sc.ready, s = sc.sleep;
    if (!r && !s) return { title: 'Getting to know you', body: 'Wear your Fit3 to bed and keep Samsung Health syncing. Your scores fill in over the first few days.' };
    const weakest = sc2 => {
      if (!sc2) return null;
      const e = Object.entries(sc2.c).filter(([, v]) => isNum(v)).sort((a, b) => a[1] - b[1])[0];
      return e && e[1] < 70 ? e[0] : null;
    };
    const w = weakest(r);
    const hint = {
      rhr: 'Your resting heart rate is above your usual level, which often follows poor sleep, illness, heat or a late heavy meal.',
      hrv: 'Your HRV is below your usual level, a sign your body is still recovering.',
      recovery: 'Your heart rate settled late in the night. A lighter, earlier dinner helps it drop sooner.',
      night: 'Last night\'s sleep was short of what you need.',
      sleepBal: 'You have built up a sleep shortfall over the past two weeks.',
      prevDay: 'Yesterday\'s activity was well outside your usual range.',
      actBal: 'Your activity over the past two weeks has been low for your goal.',
      spo2: 'Blood oxygen was lower than usual last night.',
      hydration: 'You drank less than your goal yesterday.'
    }[w] || '';
    if (!r) return { title: 'Sleep score ' + s.score, body: s.score >= 70 ? 'A solid night. Readiness appears once there are a few days of heart rate history.' : 'A lighter night. Readiness appears once there are a few days of heart rate history.' };
    const sc0 = r.score;
    if (sc0 >= 85) return { title: 'You\'re well recovered', body: 'Your body is ready for a challenge. A good day for a harder workout or a long walk.' + (hint ? ' ' + hint : '') };
    if (sc0 >= 70) return { title: 'Ready for a normal day', body: 'Recovery is solid. Train as planned and keep tonight\'s bedtime on track.' + (hint ? ' ' + hint : '') };
    if (sc0 >= 60) return { title: 'Take it a little easier', body: (hint || 'Some signs point to incomplete recovery.') + ' Keep training light and aim for an earlier night.' };
    return { title: 'Your body needs rest', body: (hint || 'Several signals are below your usual levels.') + ' Favour gentle movement, fluids and an early night. If you feel unwell, rest fully.' };
  }

  /** Plain-text weekly summary for sharing. */
  function summaryText(res, todayKey) {
    const lines = ['Health+ weekly summary (week to ' + addDays(todayKey, -1) + ')'];
    const avgOf = m => { const v = res.series(m, 8).slice(0, 7).map(x => x.v).filter(isNum); return v.length ? mean(v) : null; };
    const r = avgOf('ready'), s = avgOf('sleep'), a = avgOf('act');
    if (r !== null) lines.push('Readiness: ' + Math.round(r) + ' (' + labelOf(r) + ')');
    if (s !== null) lines.push('Sleep score: ' + Math.round(s) + ' (' + labelOf(s) + ')');
    if (a !== null) lines.push('Activity score: ' + Math.round(a) + ' (' + labelOf(a) + ')');
    const h = avgOf('sleepH'), st = avgOf('steps'), hr = avgOf('restHr'), o2 = avgOf('spo2Avg'), w = avgOf('water');
    if (h !== null) lines.push('Average sleep: ' + Math.floor(h) + ' h ' + Math.round((h % 1) * 60) + ' min');
    if (st !== null) lines.push('Average steps: ' + Math.round(st).toLocaleString('en-US'));
    if (hr !== null) lines.push('Average resting heart rate: ' + Math.round(hr) + ' bpm');
    if (o2 !== null) lines.push('Average blood oxygen: ' + Math.round(o2) + '%');
    if (w !== null) lines.push('Average water (logged days): ' + (Math.round(w * 10) / 10) + ' L');
    lines.push('Wellness estimates from a fitness band. Not a medical measurement.');
    return lines.join('\n');
  }

  root.HealthEngine = {
    DEFAULTS, LABELS, SLEEP_N, READY_N, ACT_N, SLEEP_W, READY_W, ACT_W,
    cfgOf, compute, bandOf, labelOf, summaryText, sleepScore, addDays, keyOf, eveMin, fromEve
  };
})(typeof window !== 'undefined' ? window : globalThis);
