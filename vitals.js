// Vital-signs page (vitals.html, Group 2, HLK-LD6003).
// Reads GET /api/state once a second and shows state.vitals (see vitals_ld6003.py snapshot()).
// Behaves like app.js on the main page: same language + theme storage keys (one choice for both
// pages), same text dictionary (i18n.js, keys "vitals.*"), same status lamp and banner classes.
// Never shows a number that is not a live reading: anything missing is shown as "—".
'use strict';
(function () {
  const $ = s => document.querySelector(s);
  const I18N = window.RADAR_I18N;
  const query = new URLSearchParams(location.search);   // ?lang=en  ?theme=dark
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };
  const DASH = '—';
  const POLL_MS = 1000, TIMEOUT_MS = 2500, OFFLINE_AFTER_MS = 3000, KEEP_MS = 10 * 60 * 1000;

  // ------------------------------------------------------------ language (same key as app.js)
  const LANG_KEY = 'radarsense-lang';
  let lang = store.get(LANG_KEY) === 'en' ? 'en' : 'zh';
  if (query.get('lang') === 'zh' || query.get('lang') === 'en') lang = query.get('lang');
  function t(key, vars) {
    let s = I18N[lang][key];
    if (s === undefined) s = I18N.zh[key];
    if (s === undefined) return key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => vars[k] === undefined ? m : String(vars[k])) : s;
  }
  // Enum values from the radar (presence, activity, alarm, sleep): translated if known, raw otherwise.
  const word = (group, v) => v === null || v === undefined ? DASH
    : (I18N.zh['vitals.' + group + '.' + v] !== undefined ? t('vitals.' + group + '.' + v) : String(v));
  const locale = () => lang === 'zh' ? 'zh-CN' : 'en-GB';
  function setPressed(el, on) { el.classList.toggle('active', on); el.setAttribute('aria-pressed', String(on)); }

  // ------------------------------------------------------------ theme (same key as app.js)
  const THEME_KEY = 'radarsense-theme';
  const root = document.documentElement;
  $('#themeToggle').addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    store.set(THEME_KEY, next);
    drawTrend();
  });
  // A custom accent colour chosen in the main page's "Display" settings applies here too.
  try {
    const a = String(JSON.parse(store.get('radarsense-appearance-v2') || '{}').accent || '').toLowerCase();
    const skip = [String(window.RADAR_DEFAULTS && window.RADAR_DEFAULTS.accent).toLowerCase(), '#4cb8a5', '#65dcc4', '#2f5bd3', '#1f62c9'];
    if (/^#[0-9a-f]{6}$/.test(a) && !skip.includes(a)) root.style.setProperty('--signal', a);
  } catch (_) {}

  // ------------------------------------------------------------ data
  let vitals = null, receivedAt = 0, fetchError = '';
  const history = [];        // {at: ms, hr, rr}; null value = no reading (the line breaks there)
  let lastUpdated = null;
  const RANGE_KEY = 'radarsense-vitals-range';
  let rangeMin = [1, 5, 10].includes(Number(store.get(RANGE_KEY))) ? Number(store.get(RANGE_KEY)) : 5;

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const show = (v, unit) => isNum(v) ? (unit ? v + ' ' + unit : String(v)) : DASH;
  function status() {
    if (fetchError) return 'unreachable';
    if (!vitals) return 'off';
    if (Date.now() - receivedAt > OFFLINE_AFTER_MS) return 'unreachable';
    return vitals.status || 'off';
  }
  const live = () => status() === 'streaming';
  const present = () => live() && (vitals.presence === 'present' || vitals.presence === 'weak');

  async function api(path) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(path, {cache: 'no-store', signal: controller.signal});
      if (!r.ok) throw Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  function record() {
    if (!vitals || !vitals.updated_at || vitals.updated_at === lastUpdated) return;
    lastUpdated = vitals.updated_at;
    const ok = vitals.status === 'streaming';
    history.push({at: vitals.updated_at * 1000, hr: ok && isNum(vitals.heart_rate_bpm) ? vitals.heart_rate_bpm : null,
                  rr: ok && isNum(vitals.breath_rate_bpm) ? vitals.breath_rate_bpm : null});
    while (history.length && history[0].at < Date.now() - KEEP_MS) history.shift();
  }
  async function poll() {
    try {
      const s = await api('/api/state');
      vitals = s && typeof s.vitals === 'object' ? s.vitals : null;
      receivedAt = Date.now(); fetchError = '';
      record();
    } catch (err) {
      fetchError = err && err.message ? err.message : String(err);
    }
    paint();
    setTimeout(poll, POLL_MS);
  }

  // ------------------------------------------------------------ painting
  function statusLabel(s) {
    if (I18N.zh['vitals.status.' + s] !== undefined) return t('vitals.status.' + s);
    if (I18N.zh['status.' + s] !== undefined) return t('status.' + s);   // streaming, stale, disconnected, unreachable
    return s;
  }
  function paintStatus() {
    const s = status(), c = $('#connection');
    c.textContent = statusLabel(s);
    c.className = 'link-state ' + ({streaming: 'is-ok', connecting: 'is-wait', waiting: 'is-wait'}[s] || 'is-bad');
    $('#sourceNote').textContent = live() ? t('source.live') : t('source.none');
  }
  // One sentence, most urgent first: alarm, no data, stale, nobody there, settling, measuring.
  function paintBanner() {
    const s = status(), v = vitals || {};
    let state, title, sub = '';
    if (s === 'unreachable') { state = 'off'; title = t('status.unreachable'); sub = t('vitals.b.unreachableSub'); }
    else if (s === 'off') { state = 'off'; title = t('vitals.b.disabled'); sub = t('vitals.b.disabledSub'); }
    else if (s === 'disconnected') { state = 'off'; title = t('vitals.b.offline'); sub = t('vitals.b.offlineSub'); }
    else if (s === 'connecting' || s === 'waiting') { state = 'wait'; title = statusLabel(s); }
    else if (s === 'stale') { state = 'low'; title = t('vitals.b.stale'); sub = t('vitals.b.staleSub', {s: isNum(v.age_seconds) ? Math.round(v.age_seconds) : DASH}); }
    else if (v.alarm === 'rr_high' || v.alarm === 'rr_low') { state = 'alert'; title = t('vitals.b.alarm', {a: word('alarm', v.alarm)}); sub = t('vitals.b.alarmSub'); }
    else if (!present()) { state = 'ok'; title = t('vitals.b.nobody'); sub = t('vitals.b.nobodySub'); }
    else if (v.alarm && v.alarm !== 'ok') { state = 'low'; title = t('vitals.b.noSignal'); sub = t('vitals.b.noSignalSub'); }
    else if (!isNum(v.heart_rate_bpm) && !isNum(v.breath_rate_bpm)) { state = 'wait'; title = t('vitals.b.settling'); sub = t('vitals.b.settlingSub'); }
    else { state = 'ok'; title = t('vitals.b.measuring'); sub = t('vitals.b.measuringSub', {d: show(v.distance_cm)}); }
    $('#roomStatus').className = 'banner is-' + state;
    $('#bannerTitle').textContent = title; $('#bannerSub').textContent = sub;
  }
  function average(key) {
    const since = Date.now() - rangeMin * 60000, xs = history.filter(p => p.at >= since && isNum(p[key])).map(p => p[key]);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  }
  function paintNumbers() {
    const v = vitals || {};
    for (const [id, key, avgId] of [['#hr', 'heart_rate_bpm', '#hrAvg'], ['#rr', 'breath_rate_bpm', '#rrAvg']]) {
      const value = live() && isNum(v[key]) ? v[key] : null, el = $(id);
      el.textContent = value === null ? DASH : String(value);
      el.classList.toggle('is-empty', value === null);
      const avg = value === null ? null : average(key === 'heart_rate_bpm' ? 'hr' : 'rr');   // only next to a live number
      $(avgId).textContent = avg === null ? '' : t('vitals.avg', {n: rangeMin, v: avg});
    }
  }
  function setDd(id, text, tone) { const el = $(id); el.textContent = text; el.className = tone ? 'is-' + tone : ''; }
  function paintDetails() {
    const v = vitals || {}, on = live(), here = present();
    setDd('#presence', on ? word('presence', v.presence) : DASH, on && v.presence === 'weak' ? 'warn' : '');
    setDd('#activity', on ? word('activity', v.activity) : DASH);
    // With nobody in front, the module reports 0 cm / 0 dB: those are "no value", not measurements.
    setDd('#distance', here ? show(v.distance_cm, 'cm') : DASH);
    setDd('#signal', here && isNum(v.signal_db) ? v.signal_db.toFixed(1) + ' dB' : DASH);
    const alarmTone = v.alarm === 'rr_high' || v.alarm === 'rr_low' ? 'crit' : (v.alarm && v.alarm !== 'ok' ? 'warn' : '');
    setDd('#alarm', on ? word('alarm', v.alarm) : DASH, on ? alarmTone : '');
    setDd('#sleep', on && v.sleep_state ? word('sleep', v.sleep_state) : DASH);
    setDd('#lastReading', isNum(v.age_seconds) && !fetchError ? t('vitals.ago', {s: v.age_seconds.toFixed(1)}) : DASH,
          status() === 'stale' ? 'warn' : '');
    setDd('#model', v.model || DASH);
    setDd('#port', v.port || DASH);
    setDd('#firmware', v.firmware || DASH);
    setDd('#range', Array.isArray(v.range_cm) ? v.range_cm.join('–') + ' cm' : DASH);
    setDd('#deviceId', v.device_id || DASH);
    setDd('#checksum', isNum(v.checksum_errors) ? String(v.checksum_errors) : DASH, v.checksum_errors > 0 ? 'warn' : '');
    setDd('#csv', v.csv || DASH);
    $('#age').textContent = isNum(v.age_seconds) && !fetchError ? v.age_seconds.toFixed(1) + ' s' : DASH;
    const err = fetchError || v.error;
    $('#diagnostics').textContent = err ? t('diag.error', {msg: err}) : '';
  }
  function paintClock() { $('#clock').textContent = new Date().toLocaleTimeString(locale()); }
  function paint() { paintStatus(); paintBanner(); paintNumbers(); paintDetails(); drawTrend(); }

  // ------------------------------------------------------------ time-range switch
  const rangeButtons = [1, 5, 10].map(n => $('#range' + n));
  function setRange(n) {
    rangeMin = n; store.set(RANGE_KEY, String(n));
    rangeButtons.forEach((b, i) => setPressed(b, [1, 5, 10][i] === n));
    paintNumbers(); drawTrend();
  }
  rangeButtons.forEach((b, i) => b.addEventListener('click', () => setRange([1, 5, 10][i])));

  // ------------------------------------------------------------ language switch
  function applyLang() {
    root.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = 'RadarSense · ' + t('vitals.docTitle');
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.getAttribute('data-i18n'));
    for (const [attr, target] of [['data-i18n-aria', 'aria-label'], ['data-i18n-title', 'title']])
      for (const el of document.querySelectorAll('[' + attr + ']')) el.setAttribute(target, t(el.getAttribute(attr)));
    rangeButtons.forEach((b, i) => { b.textContent = t('vitals.min', {n: [1, 5, 10][i]}); });
    setPressed($('#langZh'), lang === 'zh'); setPressed($('#langEn'), lang === 'en');
    paintClock(); paint();
  }
  function setLang(v) { lang = v; store.set(LANG_KEY, v); applyLang(); }
  $('#langZh').addEventListener('click', () => setLang('zh'));
  $('#langEn').addEventListener('click', () => setLang('en'));

  // ------------------------------------------------------------ trend chart
  // Two strips on one time axis (never two y-scales on one plot). One line each, 2 px, theme signal colour.
  const canvas = $('#trendCanvas'), ctx = canvas.getContext('2d'), tip = $('#trendTip');
  const MONO = '"IBM Plex Mono", Consolas, monospace', SANS = '"IBM Plex Sans", "Microsoft YaHei UI", sans-serif';
  let hoverX = null, layout = null;
  function colours() {
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(root) : null;
    const v = (name, dflt) => (cs && cs.getPropertyValue(name).trim()) || dflt;
    return {line: v('--signal', '#0b6f93'), rule: v('--rule', '#d5d9df'), strong: v('--rule-strong', '#b9bfc8'),
            muted: v('--muted', '#5e6873'), ink: v('--ink', '#15191e'), ink2: v('--ink-2', '#3a424c'), screen: v('--screen', '#fff')};
  }
  function niceRange(values, minSpan) {
    if (!values.length) return null;
    let lo = Math.min(...values), hi = Math.max(...values);
    if (hi - lo < minSpan) { const mid = (lo + hi) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
    const step = hi - lo > 40 ? 10 : 5;
    return [Math.max(0, Math.floor(lo / step) * step), Math.ceil(hi / step) * step];
  }
  function drawTrend() {
    if (!ctx || !canvas.getBoundingClientRect) return;
    const box = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const c = colours(), now = Date.now(), span = rangeMin * 60000, t0 = now - span;
    const left = 56, right = w - 20, top = 14, bottom = h - 34, gap = 30;
    const stripH = (bottom - top - gap) / 2;
    const xOf = at => left + (at - t0) / span * (right - left);
    const pts = history.filter(p => p.at >= t0 - 2000);
    const strips = [
      {key: 'hr', title: t('vitals.hr') + ' · ' + t('vitals.bpm'), y0: top, minSpan: 10},
      {key: 'rr', title: t('vitals.rr') + ' · ' + t('vitals.rpm'), y0: top + stripH + gap, minSpan: 6},
    ];
    layout = {left, right, t0, span, strips, stripH};
    for (const s of strips) {
      const vals = pts.map(p => p[s.key]).filter(isNum);
      s.range = niceRange(vals, s.minSpan);
      s.yOf = v => s.y0 + stripH - (v - s.range[0]) / (s.range[1] - s.range[0]) * stripH;
      // strip title, top-left inside the plot
      ctx.font = '600 13px ' + SANS; ctx.fillStyle = c.ink2; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(s.title.toUpperCase(), left + 8, s.y0 + 4);
      // frame + recessive gridlines
      ctx.strokeStyle = c.rule; ctx.lineWidth = 1;
      ctx.strokeRect(left + .5, s.y0 + .5, right - left, stripH);
      if (!s.range) {
        ctx.font = '14px ' + SANS; ctx.fillStyle = c.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(t('vitals.trendEmpty'), (left + right) / 2, s.y0 + stripH / 2);
        continue;
      }
      const [lo, hi] = s.range, step = (hi - lo) > 40 ? 20 : (hi - lo) > 20 ? 10 : 5;
      ctx.font = '13px ' + MONO; ctx.fillStyle = c.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = lo; v <= hi + 1e-9; v += step) {
        const y = Math.round(s.yOf(v)) + .5;
        ctx.strokeStyle = c.rule; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
        ctx.fillText(String(v), left - 8, y);
      }
      // the line: breaks at missing readings and at gaps longer than 5 s
      ctx.save(); ctx.beginPath(); ctx.rect(left, s.y0, right - left, stripH); ctx.clip();
      ctx.strokeStyle = c.line; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      let prev = null;
      for (const p of pts) {
        const v = p[s.key];
        if (!isNum(v)) { prev = null; continue; }
        const x = xOf(p.at), y = s.yOf(v);
        if (prev && p.at - prev.at <= 5000) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        prev = p;
      }
      ctx.stroke();
      // newest point: 8 px dot with a surface ring, only if it is a live reading
      const last = pts[pts.length - 1];
      if (last && isNum(last[s.key]) && live()) {
        ctx.beginPath(); ctx.arc(xOf(last.at), s.yOf(last[s.key]), 4, 0, Math.PI * 2);
        ctx.fillStyle = c.line; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.screen; ctx.stroke();
      }
      ctx.restore();
    }
    // shared time axis
    ctx.font = '13px ' + MONO; ctx.fillStyle = c.muted; ctx.textBaseline = 'top';
    const every = rangeMin <= 1 ? 0.25 : rangeMin <= 5 ? 1 : 2;
    for (let m = 0; m <= rangeMin + 1e-9; m += every) {
      const x = right - m / rangeMin * (right - left);
      ctx.textAlign = m === 0 ? 'right' : (Math.abs(m - rangeMin) < 1e-9 ? 'left' : 'center');
      ctx.fillText(m === 0 ? t('vitals.now') : t('vitals.minAgo', {n: m}), x, bottom + 10);
      ctx.strokeStyle = c.strong; ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, bottom); ctx.lineTo(Math.round(x) + .5, bottom + 5); ctx.stroke();
    }
    drawHover(c, pts, xOf);
  }
  // Hover: a crosshair at the nearest reading, with both values in a tooltip.
  function drawHover(c, pts, xOf) {
    if (hoverX === null || !layout || !pts.length) { if (tip) tip.hidden = true; return; }
    let best = null;
    for (const p of pts) if (!best || Math.abs(xOf(p.at) - hoverX) < Math.abs(xOf(best.at) - hoverX)) best = p;
    if (!best || Math.abs(xOf(best.at) - hoverX) > 24) { tip.hidden = true; return; }
    const x = Math.round(xOf(best.at)) + .5, {strips, stripH} = layout;
    ctx.strokeStyle = c.strong; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, strips[0].y0); ctx.lineTo(x, strips[1].y0 + stripH); ctx.stroke();
    for (const s of strips) {
      const v = best[s.key];
      if (!isNum(v) || !s.range) continue;
      ctx.beginPath(); ctx.arc(x, s.yOf(v), 4, 0, Math.PI * 2);
      ctx.fillStyle = c.line; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.screen; ctx.stroke();
    }
    const when = new Date(best.at).toLocaleTimeString(locale());
    tip.replaceChildren();
    const line = (label, value) => { const d = document.createElement('div'), sp = document.createElement('span');
      sp.textContent = label + ' '; d.append(sp, value); return d; };
    const head = document.createElement('div'); head.textContent = when;
    tip.append(head, line(t('vitals.hr'), show(best.hr, t('vitals.bpm'))), line(t('vitals.rr'), show(best.rr, t('vitals.rpm'))));
    tip.hidden = false;
    const tw = tip.offsetWidth || 160, wbox = canvas.getBoundingClientRect().width;
    tip.style.left = (x + 14 + tw > wbox ? x - 14 - tw : x + 14) + 'px';
  }
  canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); hoverX = e.clientX - r.left; drawTrend(); });
  canvas.addEventListener('mouseleave', () => { hoverX = null; drawTrend(); });
  if (typeof window.addEventListener === 'function') window.addEventListener('resize', drawTrend);

  // ------------------------------------------------------------ start
  setRange(rangeMin);
  applyLang();
  poll();
  $('#bootError').hidden = true;   // started: hide the 'script did not load' warning
  setInterval(() => { paintClock(); if (!live()) paint(); else drawTrend(); }, 1000);

  window.RADAR_VITALS = {t, history, status, paint, poll};   // for tests and the browser console
})();
