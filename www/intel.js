/* Health+ Daily Intelligence. Runs on the phone, no network, no AI service.

   1. Baselines   For each measure, your typical value (median) and typical spread over the previous
                  14 and 30 days. Last night is never part of its own baseline.
   2. Changes     A change counts only if it is unusual for you (at least one typical spread away)
                  and big enough to matter (a minimum size per measure).
   3. Links       Rules pair a change with a likely cause from earlier (late workout, short deep
                  sleep, step spike, late bedtime, sleep debt, tags). Each link is checked against
                  your own history: nights with the cause versus nights without it.
   4. Writing     The strongest finding becomes two or three plain sentences: what changed, why it
                  likely happened, and one thing to do today.
   Wellness guidance from a fitness band, never a diagnosis. */
(function (root) {
  'use strict';

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); const t = new Date(y, m - 1, d); t.setDate(t.getDate() + n); return keyOf(t); };
  const eveMin = ms => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes() - 18 * 60 + 1440) % 1440; };
  const fromEve = m => { const t = (Math.round(m) + 18 * 60 + 1440) % 1440; return pad(Math.floor(t / 60)) + ':' + pad(t % 60); };
  const hm = min => { min = Math.round(Math.abs(min)); return min >= 60 ? Math.floor(min / 60) + 'h ' + pad(min % 60) + 'm' : min + ' min'; };
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '±');
  const fk = n => Math.round(n).toLocaleString('en-US');

  /* ------------------------------------------------------------- measures */
  // src: 'night' reads the night that ended on the day; 'day' reads the previous full day.
  // rel: change is judged in percent. good: +1 higher is better, -1 lower is better, 0 neutral.
  const eveSteps = d => (d && Array.isArray(d.stepsHourly) && d.stepsHourly.length === 24 ? d.stepsHourly.slice(19).reduce((a, b) => a + (b || 0), 0) : null);
  const METRICS = [
    { id: 'restHr', name: 'Resting heart rate', short: 'RHR', src: 'night', get: d => d.restHr, min: 3, floor: 1.5, good: -1, fmt: v => Math.round(v) + ' bpm', dfmt: v => sign(v) + Math.abs(Math.round(v)) + ' bpm' },
    { id: 'lowHr', name: 'Lowest sleeping heart rate', short: 'Low HR', src: 'night', get: d => d.sleepHrLow, min: 3, floor: 1.5, good: -1, fmt: v => Math.round(v) + ' bpm', dfmt: v => sign(v) + Math.abs(Math.round(v)) + ' bpm' },
    { id: 'sleep', name: 'Total sleep', short: 'Sleep', src: 'night', get: d => (d.sleepMin >= 60 ? d.sleepMin : null), min: 30, floor: 20, good: 1, fmt: v => hm(v), dfmt: v => sign(v) + hm(v) },
    { id: 'deep', name: 'Deep sleep', short: 'Deep', src: 'night', get: d => (d.stagesOk ? d.deepMin : null), rel: 20, min: 15, floor: 8, good: 1, fmt: v => hm(v), dfmt: pctFmt },
    { id: 'rem', name: 'REM sleep', short: 'REM', src: 'night', get: d => (d.stagesOk ? d.remMin : null), rel: 20, min: 15, floor: 8, good: 1, fmt: v => hm(v), dfmt: pctFmt },
    { id: 'latency', name: 'Time to fall asleep', short: 'Latency', src: 'night', get: d => d.latencyMin, min: 10, floor: 5, good: -1, fmt: v => Math.round(v) + ' min', dfmt: v => sign(v) + Math.abs(Math.round(v)) + ' min' },
    { id: 'eff', name: 'Sleep efficiency', short: 'Efficiency', src: 'night', get: d => (d.inBedMin > 0 ? (d.mainSleepMin || d.sleepMin) / d.inBedMin * 100 : null), min: 5, floor: 3, good: 1, fmt: v => Math.round(v) + '%', dfmt: v => sign(v) + Math.abs(Math.round(v)) + ' pts' },
    { id: 'bedtime', name: 'Bedtime', short: 'Bedtime', src: 'night', get: d => (isNum(d.sleepStartMs) ? eveMin(d.sleepStartMs) : null), min: 45, floor: 20, good: -1, fmt: v => fromEve(v), dfmt: v => (v > 0 ? hm(v) + ' later' : hm(v) + ' earlier') },
    { id: 'spo2', name: 'Blood oxygen', short: 'SpO₂', src: 'night', get: d => d.spo2Avg, min: 1.5, floor: 0.7, good: 1, fmt: v => (Math.round(v * 10) / 10) + '%', dfmt: v => sign(v) + Math.abs(Math.round(v * 10) / 10) + ' pts' },
    { id: 'steps', name: 'Steps yesterday', short: 'Steps', src: 'day', get: d => d.steps, rel: 25, min: 1000, floor: 800, good: 0, fmt: v => fk(v), dfmt: pctFmt },
    { id: 'eveSteps', name: 'Evening steps yesterday', short: 'Evening steps', src: 'day', get: eveSteps, rel: 50, min: 1000, floor: 400, good: 0, fmt: v => fk(v), dfmt: pctFmt },
    { id: 'exMin', name: 'Exercise yesterday', short: 'Exercise', src: 'day', get: d => d.exMin, rel: 50, min: 15, floor: 10, good: 0, fmt: v => Math.round(v) + ' min', dfmt: v => sign(v) + Math.abs(Math.round(v)) + ' min' }
  ];
  function pctFmt(v, base) { return base ? sign(v) + Math.abs(Math.round(v / base * 100)) + '%' : sign(v) + Math.abs(Math.round(v)); }
  const MET = Object.fromEntries(METRICS.map(m => [m.id, m]));

  /* ------------------------------------------------------------- engine */
  /**
   * @param {Object} R   result of HealthEngine.compute (map, day(), idealBedtime(), tagEffects())
   * @param {Object} o   { todayKey, workouts, tags: {date:[tag]}, feedback: {findingId: {up, down}}, sleepNeedH }
   */
  function analyze(R, o) {
    const k = o.todayKey, map = R.map || {}, need = (o.sleepNeedH || 7.5) * 60;
    const dayOf = (m, key) => (m.src === 'night' ? key : addDays(key, -1));
    const val = (m, key) => { const d = map[dayOf(m, key)]; if (!d) return null; const v = m.get(d); return isNum(v) ? v : null; };

    function baseline(m, key, n) {
      const v = [];
      for (let i = 1; i <= n; i++) { const x = val(m, addDays(key, -i)); if (x !== null) v.push(x); }
      if (v.length < (n === 14 ? 5 : 10)) return null;
      const med = median(v);
      const mad = median(v.map(x => Math.abs(x - med)));
      return { med, spread: Math.max(1.4826 * mad, m.floor), n: v.length };
    }

    function change(m, key) {
      const x = val(m, key), b = baseline(m, key, 14);
      if (x === null || !b) return null;
      const delta = x - b.med, z = delta / b.spread;
      const bigEnough = m.rel ? (Math.abs(delta) >= m.min && Math.abs(delta) / Math.max(1, b.med) * 100 >= m.rel) : Math.abs(delta) >= m.min;
      return { id: m.id, value: x, base: b.med, delta, z, notable: bigEnough && Math.abs(z) >= 1, dir: Math.sign(delta), worse: m.good !== 0 && Math.sign(delta) === -m.good };
    }

    // ---- today's changes against the 14-day and 30-day baselines
    const changes = {};
    METRICS.forEach(m => {
      const c = change(m, k);
      if (!c) return;
      const b30 = baseline(m, k, 30);
      c.base30 = b30 ? b30.med : null;
      changes[m.id] = c;
    });
    const nights14 = (() => { let n = 0; for (let i = 1; i <= 14; i++) { const d = map[addDays(k, -i)]; if (d && (isNum(d.restHr) || d.sleepMin >= 60)) n++; } return n; })();
    const hasToday = !!(map[k] && (isNum(map[k].restHr) || map[k].sleepMin >= 60));

    // ---- personal evidence: does the cause line up with the effect in your own history?
    function evidence(cause, effect, threshold) {
      const withV = [], withoutV = [];
      for (let i = 1; i <= 30; i++) {
        const key = addDays(k, -i), c = cause(key), e = effect(key);
        if (c === null || e === null) continue;
        (c ? withV : withoutV).push(e);
      }
      if (withV.length < 3 || withoutV.length < 3) return { level: 'low', nWith: withV.length, nWithout: withoutV.length };
      const diff = mean(withV) - mean(withoutV);
      const cut = median(withoutV);
      const hits = withV.filter(e => (threshold > 0 ? e >= cut + threshold : e <= cut + threshold)).length;
      const holds = threshold > 0 ? diff >= threshold : diff <= threshold;
      const level = holds && withV.length >= 5 && withoutV.length >= 5 && hits / withV.length >= 0.6 ? 'high' : holds ? 'medium' : 'low';
      return { level, nWith: withV.length, nWithout: withoutV.length, diff, hits };
    }
    const rhrDelta = key => { const c = change(MET.restHr, key); return c ? c.delta : null; };

    // causes, as functions of a day key (the morning after)
    const workouts = (o.workouts || []).filter(w => isNum(w.endMs));
    function lateWorkout(key) {
      const d = map[key];
      if (!d || !isNum(d.sleepStartMs)) return null;
      return workouts.some(w => w.endMs <= d.sleepStartMs && d.sleepStartMs - w.endMs <= 3 * 3600000 && w.endMs - w.startMs >= 15 * 60000);
    }
    function lateLoad(key) {
      const lw = lateWorkout(key);
      const c = change(MET.eveSteps, key);
      if (lw === null && !c) return null;
      return !!lw || !!(c && c.notable && c.dir > 0 && c.value >= 2500);
    }
    function shortDeep(key) { const c = change(MET.deep, key) || change(MET.rem, key); return c ? c.delta < 0 && c.notable : null; }
    function stepSpike(key) {
      const s3 = [1, 2, 3].map(i => map[addDays(key, -i)]).filter(d => d && isNum(d.steps)).map(d => d.steps);
      const s14 = []; for (let i = 4; i <= 17; i++) { const d = map[addDays(key, -i)]; if (d && isNum(d.steps)) s14.push(d.steps); }
      if (s3.length < 3 || s14.length < 5) return null;
      return mean(s3) >= 1.4 * median(s14);
    }
    function lateBed(key) { const c = change(MET.bedtime, key); return c ? c.delta >= 45 : null; }
    const sleepScore = key => { const s = R.day(key).sleep; return s ? s.score : null; };
    const readyScore = key => { const s = R.day(key).ready; return s ? s.score : null; };

    const F = [];
    const add = f => F.push(f);
    const C = changes;
    const up = id => C[id] && C[id].notable && C[id].dir > 0;
    const down = id => C[id] && C[id].notable && C[id].dir < 0;
    const bt = R.idealBedtime ? R.idealBedtime() : { from: '23:00', to: '00:00' };
    const ready = readyScore(k);

    // 1. late load -> heart worked harder / less deep sleep
    if (lateLoad(k) && (up('restHr') || up('lowHr') || down('deep'))) {
      const ev = evidence(lateLoad, rhrDelta, 2);
      const lw = lateWorkout(k);
      add({ id: 'lateLoad', mode: 'recover', effects: ['restHr', 'lowHr', 'deep'].filter(x => (x === 'deep' ? down(x) : up(x))), causes: [lw ? 'lateWorkout' : 'eveSteps'], ev,
        headline: 'Your heart worked harder overnight',
        cause: lw ? 'a workout that ended close to bedtime' : 'a busy evening',
        evidenceText: ev.level !== 'low' ? 'On ' + (ev.hits || 0) + ' of ' + ev.nWith + ' nights after a late workout or busy evening in the last 30 days, your resting heart rate was at least 2 bpm higher.' : 'Late exercise often raises overnight heart rate. There are not yet enough similar nights in your history to confirm it for you.',
        action: 'Keep today easy and finish any workout at least 3 hours before bed (aim to sleep by ' + bt.from + ').' });
    }
    // 2. short deep/REM with higher RHR
    if ((down('deep') || down('rem')) && (up('restHr') || up('lowHr')) && !F.some(f => f.id === 'lateLoad')) {
      const ev = evidence(shortDeep, rhrDelta, 2);
      add({ id: 'shortDeep', mode: 'recover', effects: ['restHr', 'lowHr', 'deep', 'rem'].filter(x => (x === 'deep' || x === 'rem' ? down(x) : up(x))), causes: [], ev,
        headline: 'Lighter sleep, higher heart rate',
        cause: 'less deep and REM sleep than usual',
        evidenceText: ev.level !== 'low' ? 'On nights with short deep or REM sleep in the last 30 days, your resting heart rate averaged ' + Math.abs(Math.round(ev.diff * 10) / 10) + ' bpm higher.' : 'Short deep sleep and a higher resting heart rate often go together. Your history does not confirm it yet.',
        action: 'Favour light movement today and protect tonight\'s sleep with a calm hour before ' + bt.from + '.' });
    }
    // 3. multi-day step spike
    if (stepSpike(k) && (up('restHr') || (isNum(ready) && readyScore(addDays(k, -1)) !== null && ready <= readyScore(addDays(k, -1)) - 8))) {
      const ev = evidence(stepSpike, rhrDelta, 2);
      add({ id: 'stepSpike', mode: 'recover', effects: ['restHr'].filter(up), causes: ['steps'], ev,
        headline: 'Big activity days are catching up',
        cause: 'three days of much higher steps than your usual',
        evidenceText: ev.level !== 'low' ? 'After similar runs of high-step days, your resting heart rate averaged ' + Math.abs(Math.round(ev.diff * 10) / 10) + ' bpm higher.' : 'Several hard days in a row usually need a lighter day to recover.',
        action: 'Make today a lighter day. A relaxed walk keeps you moving without adding strain.' });
    }
    // 4. late bedtime -> worse sleep
    if (up('bedtime') && (up('latency') || down('eff') || down('sleep') || down('deep'))) {
      const ev = evidence(lateBed, key => sleepScore(key), -5);
      add({ id: 'lateBed', mode: 'maintain', effects: ['latency', 'eff', 'sleep', 'deep'].filter(x => (x === 'latency' ? up(x) : down(x))), causes: ['bedtime'], ev,
        headline: 'A late night cost you sleep',
        cause: 'going to bed later than usual',
        evidenceText: ev.level !== 'low' ? 'On nights you went to bed 45 minutes or more later than usual, your sleep score averaged ' + Math.abs(Math.round(ev.diff)) + ' points lower.' : 'A later bedtime often shortens sleep and makes it lighter.',
        action: 'Aim for lights out between ' + bt.from + ' and ' + bt.to + ' tonight.' });
    }
    // 5. sleep debt
    {
      let short = 0, seen = 0;
      for (let i = 0; i < 5; i++) { const d = map[addDays(k, -i)]; if (d && d.sleepMin >= 60) { seen++; if (d.sleepMin < need - 45) short++; } }
      if (seen >= 4 && short >= 3) {
        add({ id: 'sleepDebt', mode: isNum(ready) && ready < 70 ? 'recover' : 'maintain', effects: ['sleep'].filter(x => C[x]), causes: [], ev: { level: 'high', nWith: short },
          headline: 'Sleep debt is building',
          cause: short + ' of your last ' + seen + ' nights were well short of the ' + hm(need) + ' you need',
          evidenceText: 'Short nights add up. Recovery usually dips after three or more in a row.',
          action: 'Go to bed 30 minutes earlier tonight, around ' + bt.from + ', and keep today\'s training moderate.', strength: 1.6 + short * 0.3 });
      }
    }
    // 6. blood oxygen down and heart rate up
    if (down('spo2') && up('restHr')) {
      add({ id: 'strain', mode: 'recover', effects: ['spo2', 'restHr'], causes: [], ev: { level: 'medium' }, priority: 1.3,
        headline: 'Signs your body is under strain',
        cause: 'lower blood oxygen together with a higher resting heart rate',
        evidenceText: 'This pairing can follow heavy exertion, heat, poor sleep or the start of a cold. Wrist sensors can also misread.',
        action: 'Rest today and drink water early. If you feel breathless, feverish or unwell, see a doctor.' });
    }
    // 7. a tag from yesterday that usually hurts your sleep
    {
      const tags = (o.tags && o.tags[addDays(k, -1)]) || [];
      const fx = R.tagEffects ? R.tagEffects(o.tags || {}) : [];
      const bad = fx.filter(f => tags.includes(f.tag) && (f.sleep <= -3 || (f.ready !== null && f.ready <= -3))).sort((a, b) => a.sleep - b.sleep)[0];
      const today = sleepScore(k), usual = median([1, 2, 3, 4, 5, 6, 7].map(i => sleepScore(addDays(k, -i))).filter(isNum));
      if (bad && isNum(today) && isNum(usual) && today <= usual - 3) {
        add({ id: 'tag', mode: 'maintain', effects: ['sleep', 'deep', 'restHr'].filter(x => (x === 'restHr' ? up(x) : down(x))), causes: [], ev: { level: bad.n >= 5 ? 'high' : 'medium', nWith: bad.n }, tag: bad.tag,
          headline: '"' + bad.tag + '" showed up again',
          cause: 'yesterday\'s "' + bad.tag + '"',
          evidenceText: 'Across ' + bad.n + ' tagged days, your sleep score the next night averaged ' + Math.abs(bad.sleep) + ' points lower.',
          action: 'Note how you feel today, and plan around "' + bad.tag + '" when you can.' });
      }
    }
    // 8. good news: heart rate below usual
    if (down('restHr') && !up('lowHr')) {
      const calm = !lateLoad(k);
      add({ id: 'recovered', mode: isNum(ready) && ready < 70 ? 'maintain' : 'push', effects: ['restHr', 'lowHr'].filter(down), causes: [], ev: { level: 'medium' },
        headline: 'Recovery looks strong',
        cause: calm ? 'a calmer evening and steady sleep' : 'good overnight recovery',
        evidenceText: 'A resting heart rate below your usual level is one of the clearest signs of good recovery.',
        action: isNum(ready) && ready < 70 ? 'Train as planned and keep bedtime steady.' : 'A good day for a harder workout or a longer walk.' });
    }
    // 9. two-week drift in resting heart rate
    {
      const c = C.restHr;
      if (c && isNum(c.base30)) {
        const b14 = baseline(MET.restHr, k, 14);
        const drift = b14 ? b14.med - c.base30 : 0;
        if (drift >= 2) {
          add({ id: 'drift', mode: 'maintain', effects: ['restHr'], causes: [], ev: { level: 'medium' }, driftBpm: drift, strength: 1 + drift * 0.3,
            headline: 'Your resting heart rate is creeping up',
            cause: 'a two-week rise of ' + Math.round(drift) + ' bpm against your 30-day level',
            evidenceText: 'Slow rises often come from shorter sleep, more stress, travel or less recovery time between workouts.',
            action: 'Look at your sleep and training over the past two weeks, and add an easier day this week.' });
        }
      }
    }

    // 10. a clear change with no cause we can see
    {
      const order = ['restHr', 'lowHr', 'deep', 'rem', 'sleep', 'eff', 'latency', 'spo2'];
      const covered = {};
      F.forEach(f => f.effects.forEach(id => { covered[id] = true; }));
      const left = order.filter(id => C[id] && C[id].notable && C[id].worse && !covered[id]).sort((a, b) => Math.abs(C[b].z) - Math.abs(C[a].z));
      if (left.length && !F.some(f => f.mode === 'recover' && f.effects.length)) {
        const big = left.includes('restHr') && C.restHr.delta >= 5;
        add({ id: 'unexplained', mode: big || (isNum(ready) && ready < 60) ? 'recover' : 'maintain', effects: left.slice(0, 2), causes: [], ev: { level: 'low' },
          headline: left[0] === 'restHr' || left[0] === 'lowHr' ? 'Your heart rate is higher than usual' : 'Last night was off your usual',
          cause: 'nothing clear in your recent activity, bedtime or tags',
          evidenceText: 'Stress, a late or heavy meal, heat, dehydration or a cold coming on can all do this. Add a tag in the Journal if something was different, so Health+ can learn from it.',
          action: big ? 'Take it easier today and drink water early. If it stays high for a few days or you feel unwell, ease off and check in with a doctor.' : 'Keep today steady and see how you feel by the evening.' });
      }
    }

    // ---- rank
    const confW = { high: 1, medium: 0.8, low: 0.6 };
    const fb = o.feedback || {};
    F.forEach(f => {
      const z = f.effects.reduce((a, id) => a + (C[id] ? Math.min(4, Math.abs(C[id].z)) : 0), 0);
      const pref = fb[f.id] && fb[f.id].down >= 2 && fb[f.id].down > (fb[f.id].up || 0) ? 0.7 : 1;
      f.rank = (f.strength || Math.max(1, z)) * confW[f.ev.level || 'low'] * (f.priority || 1) * pref;
      f.confidence = f.ev.level || 'low';
    });
    F.sort((a, b) => b.rank - a.rank);

    // ---- mode
    let mode;
    if (F.length) mode = F[0].mode;
    else mode = !isNum(ready) ? 'maintain' : ready >= 85 ? 'push' : ready < 60 ? 'recover' : 'maintain';
    if (isNum(ready) && ready < 60) mode = 'recover';
    if (mode === 'push' && F.some(f => f.mode === 'recover')) mode = 'maintain';

    // ---- chips: the clearest changes
    const chips = Object.values(C).filter(c => c.notable && MET[c.id].good !== 0).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 3)
      .map(c => ({ id: c.id, text: MET[c.id].short + ' ' + MET[c.id].dfmt(c.delta, c.base), worse: c.worse }));

    const learning = nights14 < 5;
    return { todayKey: k, mode, findings: F, top: F[0] || null, changes: C, chips, learning, nights14, hasToday, ready, text: write(F[0] || null, C, mode, { learning, nights14, hasToday, ready, bt }) };
  }

  /* ------------------------------------------------------------- writing */
  function changeSentence(f, C) {
    let ids = f.effects.slice();
    let lead = null;
    if (ids.includes('restHr') && ids.includes('lowHr') && C.restHr && C.lowHr && Math.sign(C.restHr.delta) === Math.sign(C.lowHr.delta)) {
      const avg = Math.round((Math.abs(C.restHr.delta) + Math.abs(C.lowHr.delta)) / 2);
      lead = 'resting and lowest sleeping heart rate are both about ' + avg + ' bpm ' + (C.restHr.delta > 0 ? 'above' : 'below') + ' your usual';
      ids = ids.filter(x => x !== 'restHr' && x !== 'lowHr');
    }
    const parts = (lead ? [lead] : []).concat(ids.slice(0, lead ? 1 : 2).map(id => {
      const c = C[id], m = MET[id];
      if (!c) return null;
      if (id === 'deep' || id === 'rem') return m.name.toLowerCase() + ' was ' + Math.abs(Math.round(c.delta / c.base * 100)) + '% ' + (c.delta < 0 ? 'shorter' : 'longer');
      if (id === 'sleep') return 'you slept ' + hm(c.delta) + ' ' + (c.delta < 0 ? 'less' : 'more') + ' than usual';
      if (id === 'latency') return 'it took ' + hm(c.delta) + ' longer to fall asleep';
      if (id === 'eff') return 'sleep efficiency fell to ' + Math.round(c.value) + '%';
      if (id === 'spo2') return 'blood oxygen averaged ' + (Math.round(c.value * 10) / 10) + '%, ' + Math.abs(Math.round(c.delta * 10) / 10) + ' points below usual';
      return m.name.toLowerCase().replace('resting heart rate', 'resting heart rate') + ' is ' + Math.abs(Math.round(c.delta)) + ' bpm ' + (c.delta > 0 ? 'above' : 'below') + ' your usual';
    })).filter(Boolean);
    if (!parts.length) return '';
    const s = parts.join(' and ');
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  }

  function write(f, C, mode, x) {
    if (x.learning) {
      return { headline: 'Learning your baselines', body: 'Health+ compares each night with your own usual levels. It has ' + x.nights14 + ' of the 5 nights it needs from the last two weeks. Keep wearing your Fit3 to bed.', action: 'Wear the band tonight and open Health+ in the morning.' };
    }
    if (!x.hasToday) {
      return { headline: 'Waiting for last night', body: 'No sleep or heart rate from last night has reached Health Connect yet. Open Samsung Health so your Fit3 syncs, then refresh.', action: 'Sync the band, then check back.' };
    }
    if (!f) {
      const act = mode === 'push' ? 'A good day to push a little harder.' : mode === 'recover' ? 'Your readiness is low, so keep today gentle and get to bed early.' : 'Keep your usual routine and bedtime.';
      return { headline: 'Steady and on track', body: 'Your resting heart rate, sleep and activity are all within your usual range. Nothing stands out against the last two weeks.', action: act };
    }
    const what = changeSentence(f, C);
    const hedge = f.confidence === 'high' ? 'likely' : f.confidence === 'medium' ? 'probably' : 'may be';
    let why;
    if (f.id === 'recovered') why = 'That points to ' + f.cause + '.';
    else if (f.id === 'sleepDebt') why = 'This is ' + hedge + ' because ' + f.cause + '.';
    else if (f.id === 'drift') why = 'Your 14-day level shows ' + f.cause + '.';
    else if (f.id === 'shortDeep') why = 'Less deep sleep ' + (hedge === 'may be' ? 'may have' : hedge) + ' kept your heart from settling overnight.';
    else if (f.id === 'stepSpike') why = 'Your heart rate is ' + hedge + ' responding to ' + f.cause + '.';
    else if (f.id === 'unexplained') why = 'Nothing in your recent activity, bedtime or tags explains it clearly.';
    else if (f.id === 'strain') why = 'Together, ' + f.cause + ' can be a sign of strain.';
    else why = (hedge === 'may be' ? 'This may be linked to ' : 'This is ' + hedge + ' linked to ') + f.cause + '.';
    const body = [what, why].filter(Boolean).join(' ');
    return { headline: f.headline, body, action: f.action };
  }

  root.HealthIntel = { analyze, METRICS };
})(typeof window !== 'undefined' ? window : globalThis);
