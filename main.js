// Vocal Doctor · Inkwell: DOM and data plumbing. Connects to LUNA or the wasm engine, runs the
// state machine (IMPLEMENTATION.md §4), and renders the markup in index.html from logic.js /
// analysis.js data. Animation lives in inkwell-motion.js, drawings in inkwell-drawings.js.

const $ = (id) => document.getElementById(id);
const G = InkwellGeometry, D = InkwellDrawings, M = InkwellMotion;
// Web Pro (all eight at once) for Spark subscribers. The web can't check a Spark licence yet, so
// "I have Spark" is taken on trust and remembered in this browser.
const WEB_PRO_KEY = 'com.cp.vocal_doctor.web_pro';
const RX_KEY = 'com.cp.vocal_doctor.prescription';
const body = document.body;

const S = {
  luna: undefined, session: undefined, pluginIds: {}, track: undefined, slots: {}, missing: [],
  file: undefined, m: undefined, overview: [], cards: [], diag: 0, checkedIn: 0,
  active: {}, amounts: {}, selected: undefined, plan: 'free', spark: { found: {}, licensed: 0, hasSpark: false, canRun: false },
  compare: false, offset: 0, levelMatch: new VocalLogic.LevelMatch(), tune: false, toasted: new Set(),
  exam: { p: 0, rows: 0, readings: 0 }, rack: { done: 0 }, sec: 0, secAt: 0, playing: false, level: 0, busy: false,
};
const releases = [];
const tuneBindings = new Luna.Bindings();

// ───────── copy ─────────
const CHECKS = [['Background noise', 'hiss and hum in the gaps'], ['Harsh S’s', 'S, T and SH that sting'], ['Muddy or boomy', 'too much low-mid'], ['Uneven level', 'words that jump about'],
  ['Thin', 'not enough chest'], ['Dull', 'no air on top'], ['Possibly too dry', 'phrases that stop dead'], ['Demo loudness', 'release level, for a demo']];
const CHAIN_NAMES = VocalLogic.CHAIN.map((c) => c.name);
const SHORT = { noise: 'Noise', sibilance: 'S’s', mud: 'Mud', uneven: 'Level', thin: 'Thin', dull: 'Air', dry: 'Room', loud: 'Loud' };
const BLURB = {
  noise: 'Hiss, hum or room noise in the gaps between phrases. A gate shuts the gaps and opens the moment you sing.',
  sibilance: 'S, T and SH sounds that spit and sting. The de-esser only ducks those moments and leaves the rest of the voice alone.',
  mud: 'Too much low-mid and rumble, so the words blur. A narrow EQ cut takes the mud out without thinning the voice.',
  uneven: 'Some words jump out, others disappear. Gentle compression pulls them into the same room.',
  dull: 'Lacks air and detail at the top. A touch of high-end enhancement opens it up.',
  thin: 'Not enough chest and weight. The low-end enhancer adds body without mud.',
  dry: 'Phrases stop dead. A guess, from how fast they fade. A short room puts air around them.',
  loud: 'Push it up to release level for a quick demo.',
};
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const LEVEL_WORD = { severe: 'Severe', moderate: 'Moderate', mild: 'Mild', healthy: 'Fine' };
const STING = { severe: 'M0 4.5q4.5 3.5 0 7m5-8.75q4.5 5.25 0 10.5m5-12.25q4.5 7 0 14', moderate: 'M0 4.5q4.5 3.5 0 7m5-8.75q4.5 5.25 0 10.5', mild: 'M0 4.5q4.5 3.5 0 7' };
const ICON = {
  arrow: '<svg class="ic" viewBox="0 0 13 13"><path d="M4 2v7.5h7.5M1.5 4.5 4 2l2.5 2.5"/></svg>',
  hand: '<svg class="ic" viewBox="0 0 13 13"><path d="M4 7V2.5a1 1 0 0 1 2 0V6m0-4a1 1 0 0 1 2 0v4m0-3a1 1 0 0 1 2 0v5.5A3.5 3.5 0 0 1 6.5 12h0A3.5 3.5 0 0 1 3 9.5L2 7a1 1 0 0 1 2-.5"/></svg>',
  glass: '<svg class="ic" viewBox="0 0 13 13"><path d="M3 1.5h7M3 11.5h7M4 1.5c0 3 5 3.5 5 5s-5 2-5 5M9 1.5c0 3-5 3.5-5 5"/></svg>',
  lock: '<svg class="ic" viewBox="0 0 12 12"><rect x="2.5" y="5" width="7" height="5.5" rx="1"/><path d="M4 5V3.5a2 2 0 0 1 4 0V5"/></svg>',
  ext: '<svg class="ic" viewBox="0 0 12 12"><path d="M7 1.5h3.5V5M10.5 1.5 5.5 6.5M9 7v3.5H1.5V3H5"/></svg>',
  caret: '<svg class="ic" viewBox="0 0 12 12"><path d="M2.5 7.5 6 4l3.5 3.5"/></svg>',
  play: '<svg viewBox="0 0 13 13"><path d="M3 1.5v10l8.5-5z"/></svg>',
  pause: '<svg viewBox="0 0 13 13"><rect x="2.5" y="1.5" width="3" height="10" rx="1"/><rect x="7.5" y="1.5" width="3" height="10" rx="1"/></svg>',
  check: '<svg viewBox="0 0 16 14"><path d="M2 7.5 L6.5 12 L14 2"/></svg>',
};
const tickSvg = '<svg class="tick" viewBox="0 0 14 13"><path d="M2 7.5l4.5 4.5 7.5-10"/></svg>';
const sevSvg = (level, word) => level === 'healthy' ? '' : `<span class="sev" data-level="${level}"><svg viewBox="0 0 19 16"><path d="${STING[level]}"/></svg>${word ? `<span>${LEVEL_WORD[level]}</span>` : `<span class="sr-only">${LEVEL_WORD[level]}</span>`}</span>`;

// ───────── formats (§6) ─────────
const mi = D.minus;
const f1 = (v) => mi((+v).toFixed(1));
const fInt = (v) => mi(String(Math.round(v)));
const r1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const time = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const card = (id) => S.cards.find((c) => c.id === id);
const fix = (id) => slotName(VocalLogic.treatment(id).plugin) || VocalLogic.treatment(id).fix;
// The plug-in a chain slot uses: the Spark one in Pro, or on desktop LUNA, which has no standard set.
// Chain slot key → the treatment it serves.
const KEY_TREAT = { gate: 'noise', eq: 'mud', comp: 'uneven', deess: 'sibilance', hz: 'thin', khz: 'dull', verb: 'dry', max: 'loud' };
// The plug-in a chain slot uses: Spark in Pro; on desktop Free, a LUNA Channel module.
function slotName(key) {
  const sp = S.spark.found[key], std = VocalLogic.CHAIN.find((c) => c.key === key)?.name, mod = VocalLogic.CHANNEL.MODULES[KEY_TREAT[key]];
  if (S.plan === 'pro' && sp) return sp.name;
  if (S.desktop && S.plan !== 'pro') return mod ? `LUNA Channel ${mod.module}` : std;
  return std;
}
const chainIds = () => {
  if (S.plan === 'pro') return VocalLogic.sparkIds(S.desktop ? {} : S.pluginIds, S.spark);
  // Desktop Free: one LUNA Channel, one module per slot (thin and dull share the Enhancer).
  if (S.desktop) return Object.fromEntries(['gate', 'eq', 'comp', 'deess', 'hz', 'verb'].map((k) => [k, VocalLogic.CHANNEL.ID]));
  return S.pluginIds;
};
function checkSpark() { S.spark = VocalLogic.sparkCheck(S.luna?.plugins, { engine: S.luna?.engine }); return S.spark; }
const amountOf = (id) => S.active[id] ?? S.amounts[id] ?? card(id)?.amount ?? 0.5;
const problems = () => S.cards.filter((c) => c.found && c.id !== 'loud');
const fine = () => [...S.cards.filter((c) => !c.found && c.id !== 'loud'), ...S.cards.filter((c) => c.id === 'loud')];
const unavailable = (id) => !!S.track && (S.slots.channel ? !VocalLogic.CHANNEL.MODULES[id] : !S.slots[VocalLogic.treatment(id).plugin]);
const wide = () => matchMedia('(min-width: 1200px) and (min-height: 820px)').matches;
const sibN = () => (S.m?.sibilantMoments || []).length;
const quietWords = () => D.words(S.overview).filter((v) => v < -12).length;

function evidence(id, on) {
  const m = S.m, a = amountOf(id), A = D.after;
  const t = {
    noise: [`${fInt(m.noiseFloorDb)} dBFS in the gaps`, `${fInt(m.noiseFloorDb)} → ${fInt(A.noise(m, a))} dBFS`],
    sibilance: [`${sibN()} stingers, first ${(m.sibilantMoments[0]?.start ?? 0).toFixed(1)} s`, `${f1(D.sibMax(m))} → ${f1(A.sibilance(m, a))} dBFS`],
    mud: [`${D.pct(D.share(m.mudDb))} at 200–500 Hz`, `${D.pct(D.share(m.mudDb))} → ${D.pct(A.mud(m, a))} at 200–500 Hz`],
    uneven: [`${Math.round(m.levelSpreadDb)} dB between words`, `${Math.round(m.levelSpreadDb)} → ${Math.round(A.uneven(m, a))} dB between words`],
    dull: ['little air above 10 kHz', `air ${D.pct(D.share(m.airDb))} → ${D.pct(A.dull(m, a))}`],
    thin: ['not enough chest', `chest +${Math.round(A.thin(m, a))} dB`],
    dry: ['phrases stop dead', `tails ${(m.decaySeconds ?? 0).toFixed(1)} → ${A.dry(m, a).toFixed(1)} s`],
    loud: [`loud parts at ${f1(m.loudDb)} dBFS`, `${f1(m.loudDb)} → ${f1(A.loud(m, a))} dBFS`],
  }[id];
  return unavailable(id) ? 'plug-in not on this engine' : t[on ? 1 : 0];
}
function detailEvidence(id) {
  const m = S.m;
  return {
    noise: `gaps at ${fInt(m.noiseFloorDb)} dBFS · ${Math.round(m.loudDb - m.noiseFloorDb)} dB under the vocal`,
    sibilance: `${sibN()} stingers · first at ${(m.sibilantMoments[0]?.start ?? 0).toFixed(1)} s`,
    mud: `${D.pct(D.share(m.mudDb))} of the energy at 200–500 Hz`,
    uneven: `loud and quiet words ${Math.round(m.levelSpreadDb)} dB apart`,
    dull: `${D.pct(D.share(m.airDb))} of the energy above 10 kHz`,
    thin: `chest at ${f1(m.bodyDb)} dB`,
    dry: `phrases fade in ${(m.decaySeconds ?? 0).toFixed(1)} s`,
    loud: `loud parts at ${f1(m.loudDb)} dBFS`,
  }[id];
}
function fineReading(id) {
  const m = S.m, clean = body.dataset.state === 'clean';
  return {
    noise: `${fInt(m.noiseFloorDb ?? -120)} dBFS`, sibilance: 'none over the line', mud: `${D.pct(D.share(m.mudDb))} low-mid`, uneven: `${f1(m.levelSpreadDb)} dB spread`,
    thin: clean ? `chest ${f1(m.bodyDb)} dB` : `${f1(m.bodyDb)} dB chest`, dull: `air ${D.pct(D.share(m.airDb))}`, dry: `${(m.decaySeconds ?? 0).toFixed(clean ? 2 : 1)} s tails`, loud: `${f1(m.loudDb)} dBFS`,
  }[id];
}
// What changed: [[label, value, sub], [label, value, sub]]
function stats(id, on, cmp) {
  const m = S.m, a = amountOf(id), A = D.after, n = sibN(), times = (m.sibilantMoments || []).map((s) => r1(s.start)).join(' · ') + ' s';
  if (unavailable(id)) return [[{ uneven: 'Between words' }[id] || 'Reading', `${Math.round(m.levelSpreadDb)} dB`, 'loud vs quiet'], ['Status', 'Can’t treat', 'plug-in missing']];
  const T = {
    noise: [['In the gaps', `${fInt(m.noiseFloorDb)} dBFS`, `${Math.round(m.loudDb - m.noiseFloorDb)} dB under the voice`, `${fInt(A.noise(m, a))} dBFS`, `was ${fInt(m.noiseFloorDb)}`], ['Gap time', `${(m.gapSeconds ?? 0).toFixed(2)} s`, `of ${m.duration.toFixed(1)} s`]],
    sibilance: [['Loudest S', `${f1(D.sibMax(m))} dBFS`, `${n} over the line`, `${f1(A.sibilance(m, a))} dBFS`, `was ${f1(D.sibMax(m))}`], ['Caught', `0 of ${n}`, times, `${n} of ${n}`, times]],
    mud: [['200–500 Hz', D.pct(D.share(m.mudDb)), 'of the energy', D.pct(A.mud(m, a)), `was ${D.pct(D.share(m.mudDb))}`], ['Rumble', `${f1(m.rumbleDb)} dB`, 'below 80 Hz']],
    uneven: [['Between words', `${Math.round(m.levelSpreadDb)} dB`, 'loud vs quiet', `${Math.round(A.uneven(m, a))} dB`, `was ${Math.round(m.levelSpreadDb)}`], ['Quiet words', String(quietWords()), 'of 10']],
    dull: [['Above 10 kHz', D.pct(D.share(m.airDb)), 'of the energy', D.pct(A.dull(m, a)), `was ${D.pct(D.share(m.airDb))}`], ['Presence', D.pct(D.share(m.presenceDb)), '2–5 kHz']],
    thin: [['Chest', `${f1(m.bodyDb)} dB`, '100–250 Hz', `+${Math.round(A.thin(m, a))} dB`, `was ${f1(m.bodyDb)}`], ['Loud parts', `${f1(m.loudDb)} dBFS`, 'unchanged']],
    dry: [['Tails', `${(m.decaySeconds ?? 0).toFixed(1)} s`, 'phrase fade', `${A.dry(m, a).toFixed(1)} s`, `was ${(m.decaySeconds ?? 0).toFixed(1)}`], ['Reading', 'a guess', 'from how fast they fade']],
    loud: [['Loud parts', `${f1(m.loudDb)} dBFS`, 'before', `${f1(A.loud(m, a))} dBFS`, `was ${f1(m.loudDb)}`], ['Ceiling', '−1 dBFS', 'never over']],
  }[id];
  return T.map(([k, v0, s0, v1, s1], i) => {
    if (cmp) return i === 0 ? [k, v0, v1 ? `treated: ${v1.replace(/ dBFS$/, '')}` : s0] : [k, id === 'sibilance' ? `0 of ${n}` : v0, 'while you hold C'];
    return on && v1 ? [k, v1, s1] : [k, v0, s0];
  });
}
function toastFor(id) {
  const m = S.m, a = amountOf(id), A = D.after;
  return {
    noise: 'Gate’s on. The gaps are silent now.',
    sibilance: `De-esser’s on. ${NUM[sibN()] || sibN()} stingers shaved by about ${Math.round(G.deEssDb(a))} dB.`,
    mud: `EQ’s on. Low-mid down from ${D.pct(D.share(m.mudDb))} to ${D.pct(A.mud(m, a))}.`,
    uneven: `Compressor’s on. Words now ${Math.round(A.uneven(m, a))} dB apart, not ${Math.round(m.levelSpreadDb)}.`,
    dull: `Air’s on. The top end opens by ${Math.round(a * 9)} dB.`,
    thin: `Chest’s on. ${Math.round(A.thin(m, a))} dB of weight underneath.`,
    dry: `Room’s on. Tails now ${A.dry(m, a).toFixed(1)} s.`,
    loud: `Maximizer’s on. Loud parts up to ${f1(A.loud(m, a))} dBFS.`,
  }[id];
}

// ───────── toast ─────────
function toast(msg, tone = 'done') {
  const t = $('toast');
  t.dataset.tone = tone; t.querySelector('span').textContent = msg;
  const top = document.querySelector('.topbar').getBoundingClientRect(), chart = $('results').getBoundingClientRect();
  if (S.plan === 'pro' && body.dataset.hasFile !== undefined) { t.style.top = `${chart.top - top.top + 6}px`; t.style.left = `${chart.left + chart.width / 2}px`; }
  else { t.style.top = ''; t.style.left = ''; }
  M.toast(t, false); requestAnimationFrame(() => M.toast(t, true));
}

// ───────── top bar ─────────
function renderTop() {
  const st = body.dataset.state, pro = S.plan === 'pro', used = Object.keys(S.active).filter((k) => k !== 'loud').length;
  body.toggleAttribute('data-has-file', !!S.file && ['listening', 'placing', 'results', 'clean'].includes(st));
  $('file-name').textContent = S.file?.name || ''; $('file-dur').textContent = S.m ? `${S.m.duration.toFixed(1)} s` : '';
  $('pro-extras').hidden = !(pro && body.hasAttribute('data-has-file'));
  $('try-pro').hidden = pro || st === 'blocked';
  $('plan').innerHTML = pro ? '<span class="stamp" id="pro-stamp">Pro</span><span class="plan__count">all 8 at once</span>'
    : `Free <span class="plan__slots">${[0, 1, 2].map((i) => `<i class="plan__slot"${i < used ? ' data-used' : ''}></i>`).join('')}</span><span class="plan__count">${body.hasAttribute('data-has-file') ? `${used} of 3` : '3 at a time'}</span>`;
}

// ───────── health gauge (§5.2) ─────────
const arc = (r0, r1, deg) => {
  const p = (r, a) => [46 - r * Math.cos((a * Math.PI) / 180), 48 - r * Math.sin((a * Math.PI) / 180)];
  if (deg <= 0) return '';
  const [x0, y0] = p(r1, 0), [x1, y1] = p(r1, deg), [x2, y2] = p(r0, deg), [x3, y3] = p(r0, 0), lg = deg > 180 ? 1 : 0;
  return `M${x0} ${y0}A${r1} ${r1} 0 ${lg} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${lg} 0 ${x3} ${y3}Z`;
};
document.querySelector('.gauge__track').setAttribute('d', arc(36.8, 46, 180));
$('gauge-ticks').setAttribute('d', Array.from({ length: 11 }, (_, i) => {
  const a = (i * 18 * Math.PI) / 180, r0 = i % 5 === 0 ? 26 : 29;
  return `M${(46 - 32 * Math.cos(a)).toFixed(1)} ${(48 - 32 * Math.sin(a)).toFixed(1)}L${(46 - r0 * Math.cos(a)).toFixed(1)} ${(48 - r0 * Math.sin(a)).toFixed(1)}`;
}).join(''));
let shownScore = null;
function renderHealth() {
  const st = body.dataset.state, score = S.cards.length ? G.health(S.cards, S.active) : null, anyOn = Object.keys(S.active).some((k) => k !== 'loud');
  let n = null, status = 'No reading yet', delta = 'drop a vocal to start', needle = 0, tone = '';
  if (st === 'dragover') { status = 'Ready when you are'; needle = 8; tone = 'paint'; }
  if (st === 'listening') { status = 'Taking a reading'; delta = 'listening'; needle = 55; }
  if (st === 'error') { status = 'No reading'; delta = 'that file didn’t decode'; }
  if (st === 'blocked') { status = 'Waiting'; delta = 'open a session in LUNA'; }
  if (['placing', 'results'].includes(st)) {
    n = S.compare ? S.diag : score; needle = n; status = S.compare ? 'The original' : G.healthStatus(score); tone = S.compare ? 'compare' : 'paint';
    delta = S.compare ? `treated reads ${score}` : anyOn ? `+${score - S.diag} since diagnosis` : `${problems().length} problems found`;
  }
  if (st === 'clean') { n = 100; needle = 100; status = 'Clean bill of health'; delta = '8 of 8 checks fine'; tone = 'paint'; }
  const sc = $('health-score');
  sc.toggleAttribute('data-empty', n == null);
  if (n == null) sc.textContent = '–'; else M.count(sc, n, renderHealth.instant ? null : shownScore);
  shownScore = n;
  $('health-status').textContent = status;
  $('health-status').style.color = tone === 'paint' ? '' : tone === 'compare' ? '' : 'var(--iw-text-muted)';
  $('health-delta').textContent = delta;
  $('health').dataset.mode = S.compare ? 'compare' : '';
  $('gauge-value').setAttribute('d', n == null ? '' : arc(36.8, 46, 1.8 * n));
  M.needle($('gauge-needle'), needle);
  const ghost = $('gauge-ghost');
  ghost.hidden = !(anyOn && ['results', 'placing'].includes(st));
  ghost.style.setProperty('--deg', `${G.needleDeg(S.compare ? score : S.diag)}deg`);
  $('sidebar').toggleAttribute('data-dim', st === 'blocked');
  $('health-live').setAttribute('aria-label', n == null ? `Vocal health, ${status}` : `Vocal health ${n} out of 100, ${status}`);
}

// ───────── sidebar ─────────
function rowHtml(c, rank, { busy, pendingReading } = {}) {
  const on = S.active[c.id] != null, sel = S.selected === c.id, na = unavailable(c.id);
  const ev = pendingReading ? 'weighing it up…' : evidence(c.id, on);
  return `<li class="row" role="option" data-id="${c.id}" aria-selected="${sel}"${na ? ' data-available="false"' : ''}${pendingReading ? ' data-pending-reading' : ''}
    aria-label="${esc(`${c.title}, ${c.level}, ${ev}`)}"><span class="row__rank">${rank}</span>
    <div><div class="row__title">${esc(c.title)}</div><div class="row__meta">${sevSvg(c.level)}<span class="row__evidence">${esc(ev)}</span></div></div>
    <button class="switch" role="switch" aria-checked="${on}" aria-label="Treat ${esc(c.title)}"${na ? ' aria-disabled="true"' : ''}${busy ? ' data-busy' : ''}><i class="switch__knob"></i></button></li>`;
}
function fineHtml(c, { pending } = {}) {
  const pro = S.plan === 'pro', st = body.dataset.state;
  const title = st === 'clean' && c.id === 'loud' ? 'Loudness' : c.title;
  let end = `<span class="mono">${pending ? '…' : esc(fineReading(c.id))}</span>`;
  if (c.id === 'loud' && st !== 'clean' && !pending) end = pro ? `<button class="switch" role="switch" data-id="loud" aria-checked="${S.active.loud != null}" aria-label="Treat Demo loudness"><i class="switch__knob"></i></button>`
    : `<button class="chip-pro" data-pencil data-open-pro>${ICON.lock}Pro</button>`;
  if (c.id === 'loud' && pending) end = '';
  return `<li class="fine__row"${pending ? ' data-pending' : ''}>${tickSvg}<span>${esc(title)}</span>${end}</li>`;
}
function renderSidebar() {
  const st = body.dataset.state, host = body.dataset.host;
  const out = [];
  if (['idle', 'dragover', 'error', 'blocked'].includes(st)) {
    out.push(`<div class="list-head"><span>What I listen for</span><small>8 checks</small></div>
      <ul class="checks">${CHECKS.map(([t, d]) => `<li class="check"><i class="pdot"></i><div><b>${t}</b><small>${d}</small></div></li>`).join('')}</ul>`);
    if (host === 'browser' && st !== 'blocked') out.push('<div class="side-note"><b>Nothing leaves this page.</b><span>The listening happens right here in your browser.</span></div>');
  } else if (st === 'listening') {
    const P = problems(), shown = P.slice(0, S.exam.rows), pend = P.length - shown.length;
    out.push(`<div class="list-head"><span>Found ${shown.length} so far</span><small>worst first</small></div>
      <ul class="problems" id="cards">${shown.map((c, i) => rowHtml(c, i + 1, { busy: true, pendingReading: i === shown.length - 1 && pend > 0 })).join('')}${'<li class="row" data-pending></li>'.repeat(Math.max(0, pend))}</ul><hr>`);
    const F = fine();
    out.push(`<div class="list-head"><span>Still checking</span><small>${F.length} to go</small></div><ul class="fine" id="fine">${F.map((c) => fineHtml(c, { pending: true })).join('')}</ul>`);
  } else if (st === 'clean') {
    out.push(`<div class="list-head"><span>8 look fine</span><small>nothing to treat</small></div><ul class="fine" id="fine">${['noise', 'sibilance', 'mud', 'uneven', 'thin', 'dull', 'dry', 'loud'].map((id) => card(id)).filter(Boolean).map((c) => fineHtml(c)).join('')}</ul>
      <div class="side-card side-note"><b>Checked in ${Math.max(0.1, S.checkedIn).toFixed(1)} s</b><span class="mono">${S.m.duration.toFixed(1)} s of audio · ${S.m.voiced} of ${S.m.frames} frames voiced</span></div>`);
  } else {
    const P = problems(), F = fine(), busy = st === 'placing';
    out.push(`<div class="list-head"><span id="problem-count">${P.length} problem${P.length === 1 ? '' : 's'}</span><small>worst first</small></div>
      <ul class="problems" id="cards" role="listbox" aria-label="Problems, worst first">${P.map((c, i) => rowHtml(c, i + 1, { busy })).join('')}</ul><hr>
      <div class="list-head"><span id="fine-count">${F.length} look fine</span><small>nothing to do</small></div><ul class="fine" id="fine">${F.map((c) => fineHtml(c)).join('')}</ul>`);
    const on = Object.keys(S.active);
    out.push(`<div class="session-card"><div class="session-card__head"><span>This session</span><span class="mono">${on.length} treatment${on.length === 1 ? '' : 's'} on</span></div>
      ${on.map((id) => `<div class="session-card__rx"><span>${fix(id)}</span><span class="mono">${Math.round(S.active[id] * 100)}%</span></div>`).join('')}
      <button class="chip-pencil" data-save-rx${S.plan === 'pro' ? '' : ' data-pencil'}>${S.plan === 'pro' ? '' : ICON.lock}Save as a prescription${S.plan === 'pro' ? '' : ' · Pro'}</button></div>`);
  }
  $('side-lists').innerHTML = out.join('');
}

// ───────── chart head, wave, transport ─────────
function renderHead() {
  const st = body.dataset.state, anyOn = Object.keys(S.active).length > 0;
  const L = (cls, t, muted) => `<span class="${muted ? 'pencil' : 'ink'}"><i class="${cls}"></i>${t}</span>`;
  let legend = '', status = '';
  const dot = (tone, t) => `<i class="status-dot"${tone ? ` data-tone="${tone}"` : ''}></i>${t}`;
  const play = S.playing ? dot('', 'Playing') : dot('off', 'Stopped');
  if (st === 'idle') legend = L('hollow', 'Waiting for a vocal');
  if (st === 'dragover') legend = L('ink', 'Got a pulse');
  if (st === 'error') legend = L('sting', 'No pulse in that one');
  if (st === 'blocked') legend = L('hollow', 'No session open');
  if (st === 'listening') { legend = L('shade', 'Found so far'); status = dot('', `Listening · ${(S.exam.p * S.m.duration).toFixed(1)} of ${S.m.duration.toFixed(1)} s`); }
  if (st === 'placing') { legend = L('ink-hollow', 'Nothing treated yet'); status = dot('paint', 'Putting it on a track'); }
  if (st === 'clean') { legend = L('ink-hollow', 'Nothing needs treating'); status = play; }
  if (st === 'results') {
    if (S.compare) { legend = L('dash', 'Treated', true).replace('class="pencil"', 'class="pencil" style="color:var(--iw-text-ink-muted)"') + L('pencil-fill', 'As recorded · now playing'); status = dot('pencil', `Original, level-matched ${S.offset >= 0 ? '+' : ''}${f1(S.offset)} dB`); }
    else if (anyOn) { legend = `<span class="ink"><i></i>Treated</span><span class="pencil"><i></i>As recorded</span>`; status = play; }
    else { legend = L('ink-hollow', 'Nothing treated yet'); status = play; }
  }
  $('legend').innerHTML = legend;
  $('status').innerHTML = status;
  $('status').dataset.tone = !S.playing && ['results', 'clean'].includes(st) && !S.compare ? 'off' : '';
}

const FLAT = 'M0 20L236 20C242 20 244 18 247 12C250 4 253 4 255 14C257 30 260 36 263 26C266 16 268 18 272 20L572 20';
const FLAT_OVER = 'M0 20L210 20C226 20 232 26 244 22C256 18 258 -4 270 2C282 8 286 34 296 30C306 26 310 14 324 18C334 20 340 20 572 20';
const FLAT_ERR = 'M0 20L250 20C256 20 258 14 262 12M284 26C288 24 292 20 298 20L572 20';
function renderWave() {
  const st = body.dataset.state;
  $('flat-path').setAttribute('d', st === 'dragover' ? FLAT_OVER : st === 'error' ? FLAT_ERR : FLAT);
  $('drop-tag').innerHTML = { idle: `${ICON.arrow}Drop the take on the line`, dragover: `${ICON.hand}Let go. I’m listening.`, error: `${ICON.arrow}Try another file on the line`, blocked: `${ICON.glass}Waiting for a LUNA session` }[st] || '';
  const dur = S.m?.duration || 12.2;
  let r = '';
  for (let t = 0; t <= dur + 1e-6; t++) r += `<i style="left:${(t / dur) * 100}%"${t % 2 ? '' : ' data-major'}></i>${t % 2 ? '' : `<span style="left:${(t / dur) * 100}%">${t}s</span>`}`;
  $('ruler').innerHTML = r;
  if (!S.m) return;
  const amps = G.ampsFromOverview(S.overview), markers = S.m.sibilantMoments || [];
  const orig = G.envelope(amps, 1000, 136), treated = G.envelope(G.treatedAmps(amps, S.active, dur, markers), 1000, 136);
  const swap = S.compare;
  document.querySelector('.wave__onion path').setAttribute('d', swap ? treated : orig);
  document.querySelector('.wave__body path').setAttribute('d', swap ? orig : treated);
  document.querySelector('.wave__played path').setAttribute('d', treated);
  document.querySelector('.wave__onion').toggleAttribute('data-hidden', !Object.keys(S.active).length);
  const sibOn = S.active.sibilance != null;
  $('marks').innerHTML = markers.map((mk, i) => `<span class="sting-mark" data-i="${i}" style="left:${(mk.start / dur) * 100}%"${sibOn ? ' data-treated' : ''}><svg viewBox="0 0 18 13"><path d="M2 3 L6 10 M9 1 L9 9 M16 3 L12 10"/></svg></span>`).join('');
  // Noise specks in the gaps, diagnosis only.
  const noise = document.querySelector('.wave__noise'), w = $('stage').clientWidth;
  let sp = '';
  if (S.active.noise == null && card('noise')?.found) {
    for (let i = 0; i < amps.length; i++) {
      if (amps[i] > 0.02) continue;
      let j = i; while (j < amps.length && amps[j] <= 0.02) j++;
      if (j - i >= 3) {
        const x0 = (i / (amps.length - 1)) * w, x1 = ((j - 1) / (amps.length - 1)) * w;
        for (let x = x0; x <= x1; x += 5) for (const dy of [-9, -3, 4, 10]) sp += `<i style="left:${x.toFixed(1)}px;top:${68 + dy - 1.25}px"></i>`;
      }
      i = j;
    }
  }
  noise.innerHTML = sp;
  $('playhead').hidden = !['results', 'placing', 'clean', 'listening'].includes(st);
  paintPosition();
}
function renderTransport() {
  const st = body.dataset.state, off = ['idle', 'dragover', 'listening', 'error', 'blocked'].includes(st);
  $('transport').setAttribute('aria-disabled', String(off));
  $('play').innerHTML = S.playing ? ICON.pause : ICON.play;
  $('play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
  $('time').innerHTML = `${time(S.sec)} <span>/ ${time(S.m && !off ? S.m.duration : 0)}</span>`;
  const clean = st === 'clean';
  $('compare').toggleAttribute('disabled', clean); $('compare').setAttribute('aria-disabled', String(clean));
  $('compare-label').textContent = clean ? 'Nothing to compare' : S.compare ? 'Let go to snap back' : 'Hold to hear the original';
  $('compare-note').textContent = S.compare ? 'hearing the original' : 'level-matched';
  $('compare').setAttribute('aria-pressed', String(S.compare));
}
function paintPosition() {
  if (!S.m) return;
  const p = Math.min(1, S.sec / S.m.duration), w = $('stage').clientWidth;
  $('playhead').style.setProperty('--x', `${p * w}px`);
  document.querySelector('.wave__played').style.setProperty('--played', `${p * 100}%`);
  $('playhead').querySelector('.playhead__head').style.setProperty('--level-scale', String(1 + S.level * 0.5));
  $('meter-bar').style.setProperty('--level', String(Math.min(1, S.level)));
  const t = $('time'); if (t.firstChild) t.firstChild.nodeValue = `${time(S.sec)} `;
}

// ───────── focus + treatment bar ─────────
const step = (n, t, d) => `<div class="side-list__item"><span class="mono">${n}</span><div><b>${t}</b><small>${d}</small></div></div>`;
const fact = (k, v, display) => `<div class="side-list__item"><span>${k}</span><span class="${display ? 'display' : 'mono'}">${esc(v)}</span></div>`;
function renderFocus() {
  const st = body.dataset.state, F = $('focus'), T = $('treatbar'), formats = '<span class="mono">WAV, AIFF, MP3 or FLAC · one voice · up to 10 minutes</span>';
  tuneBindings.clear();
  F.removeAttribute('data-mode');
  if (['idle', 'dragover'].includes(st)) {
    const pitch = `<div class="pitch"><h2>Something’s off about that vocal?<br>Let’s find out what.</h2><p>Drop one recorded voice above. I’ll listen, say what’s wrong in plain English, and put the right Universal Audio plug-in on each problem. You decide how far to push it.</p>
      <div class="pitch__actions"><button class="btn btn--primary" data-choose>Choose a vocal</button><button class="btn btn--quiet" data-borrow>or borrow our test singer</button></div></div>`;
    const visit = `<div class="side-list"><b>How a visit goes</b>${step(1, 'Listen', 'about a second')}${step(2, 'Diagnose', 'worst first, with evidence')}${step(3, 'Treat', 'one switch per problem')}${step(4, 'Compare', 'hold C, same loudness')}</div>`;
    if (wide()) {
      F.dataset.mode = 'pitch-wide';
      F.innerHTML = `<div class="band-a">${pitch}${visit}</div><div class="previews"><div class="previews__head"><b>What I can hear</b><small>three of the eight checks, drawn from a real problem take</small></div>
        <div class="previews__row">${[['noise', 'Hiss in the gaps'], ['sibilance', 'S’s that sting'], ['mud', 'Mud at 200–500 Hz']].map(([id, l]) => `<div><div class="drawing" data-preview="${id}"></div><b>${l}</b></div>`).join('')}</div></div>`;
      renderPreviews();
    } else { F.dataset.mode = 'pitch'; F.innerHTML = pitch + visit; }
    T.innerHTML = formats;
  } else if (st === 'error') {
    const f = S.badFile || {};
    F.dataset.mode = 'pitch';
    F.innerHTML = `<div class="pitch"><h2>That file wouldn’t open.</h2><p>“${esc(f.name || 'that file')}” isn’t a format I can decode here. Export it as WAV, AIFF, MP3 or FLAC and drop it again. Nothing was put on a track.</p>
      <div class="pitch__actions"><button class="btn btn--primary" data-choose id="choose-another">Choose another file</button><button class="btn btn--quiet" data-borrow>or borrow our test singer</button></div></div>
      <div class="side-list facts"><b>What happened</b>${fact('File', f.name || '—')}${fact('Size', f.size ? `${(f.size / 1e6).toFixed(1)} MB` : '—')}${fact('Codec', f.codec || '—')}${fact('Track created', 'no')}</div>`;
    T.innerHTML = formats;
  } else if (st === 'blocked') {
    F.dataset.mode = 'pitch';
    F.innerHTML = `<div class="pitch"><h2>Open a session in LUNA,<br>then we’ll talk.</h2><p>Vocal Doctor puts your take on a new track in the session you have open. Open or create one in LUNA and this window wakes up by itself. No reload needed.</p>
      <div class="pitch__actions"><button class="btn btn--pencil on-cel" disabled>Choose a vocal</button><small>available once a session is open</small></div></div>
      <div class="side-list"><b>In LUNA</b>${[['1', 'File › New Session, or open a recent one.'], ['2', 'Come back here. The chart wakes up.'], ['3', 'Drop the vocal. It lands on its own track.']].map(([n, t]) => `<div class="side-list__item" data-top><span class="mono">${n}</span><p>${t}</p></div>`).join('')}</div>`;
    T.innerHTML = '<span class="mono">Running inside LUNA · session: none</span>';
  } else if (st === 'listening') {
    F.dataset.mode = 'exam';
    F.innerHTML = '<h2>The examination</h2><ul class="readings" id="readings"></ul>';
    renderReadings();
    T.innerHTML = '<div class="treatbar__plugin"><small>Treatments</small><b>ready after the reading</b></div>';
  } else if (st === 'placing') {
    F.dataset.mode = 'rack';
    F.innerHTML = `<div class="rack__head"><h2>Setting up the rack</h2><span class="mono" id="rack-count"></span></div><div class="rack" id="rack">${VocalLogic.CHAIN.map((c, i) => `<div class="slot" data-i="${i}"><span class="mono">${i + 1}</span><b>${esc(slotName(c.key))}</b><small></small></div>`).join('')}</div>`;
    T.innerHTML = '<div class="treatbar__plugin"><small>Rack</small><b id="rack-bar-label"></b></div><div class="progress"><i id="rack-progress"></i></div>';
    renderRack();
  } else if (st === 'clean') {
    F.dataset.mode = 'clean';
    F.innerHTML = `<div class="verdict"><span class="all-clear" id="all-clear">ALL CLEAR</span><h2>Clean bill of health.</h2><p>Eight checks, nothing to treat. Whoever recorded this knew what they were doing. Take the compliment.</p></div>
      <div class="side-list facts"><b>The numbers</b>${fact('Noise floor', `${fInt(S.m.noiseFloorDb ?? -120)} dBFS`, 1)}${fact('Level spread', `${f1(S.m.levelSpreadDb)} dB`, 1)}${fact('S moments', String(sibN()), 1)}${fact('Loud parts', `${f1(S.m.loudDb)} dBFS`, 1)}</div>`;
    T.innerHTML = `<button class="btn btn--primary" data-new>Check another vocal</button><span class="treatbar__q">Want a louder demo version?</span>
      <button class="chip-loud"${S.plan === 'pro' ? ' data-treat-loud' : ' data-open-pro data-pencil'}>${S.plan === 'pro' ? '' : ICON.lock}Demo loudness${S.plan === 'pro' ? '' : ' · Pro'}</button>`;
  } else if (st === 'results') renderDetail();
}

function renderPreviews() {
  const go = (data) => document.querySelectorAll('[data-preview]').forEach((el) => {
    const c = data.cards.find((x) => x.id === el.dataset.preview);
    D.render(el, { id: c.id, card: c, m: data.m, overview: data.overview, amount: c.amount, treated: false, handle: false });
  });
  if (previewData) return go(previewData);
  loadTestSinger().then(async (file) => {
    const audio = await decode(file), ch = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const m = VocalAnalysis.analyse(ch, audio.sampleRate);
    previewData = { m, overview: VocalAnalysis.overview(ch, 120), cards: VocalLogic.diagnose(m).map((c) => ({ ...c, title: c.title.replace(/'/g, '’') })) };
    if (body.dataset.state === 'idle' && wide()) go(previewData);
  }).catch(() => {});
}
let previewData;

const READINGS = [['noise', 'Noise floor', (m) => `${f1(m.noiseFloorDb ?? -120)} dBFS`], ['sibilance', 'S moments', (m) => `${sibN()} · ${(m.sibilantMoments || []).map((s) => s.start.toFixed(2)).join(', ')} s`],
  ['mud', 'Low-mid share', (m) => D.pct(D.share(m.mudDb))], ['uneven', 'Level spread', (m) => `${f1(m.levelSpreadDb)} dB`], ['dull', 'Air above 10 kHz', (m) => D.pct(D.share(m.airDb))],
  ['thin', 'Chest 80–250 Hz', (m) => `${f1(m.bodyDb)} dB`], ['dry', 'Phrase tails', (m) => `${(m.decaySeconds ?? 0).toFixed(2)} s`], ['loud', 'Loudness', (m) => `${f1(m.loudDb)} dBFS`]];
function renderReadings() {
  const el = $('readings'); if (!el) return;
  el.innerHTML = READINGS.map(([id, k, v], i) => {
    const done = i < S.exam.readings, c = card(id), prob = done && c?.found && id !== 'loud';
    const mark = !done ? '<i class="pdot"></i>' : prob ? sevSvg(c.level) : tickSvg;
    return `<li class="reading"${done ? '' : ' data-pending'}${prob ? ' data-problem' : ''}><span class="reading__mark">${mark}</span><span class="reading__k">${k}</span><span class="reading__lead"></span><span class="reading__v">${done ? esc(v(S.m)) : '—'}</span></li>`;
  }).join('');
}
function renderRack() {
  const done = S.rack.done, ids = chainIds(), keys = VocalLogic.CHAIN.map((c) => c.key);
  const present = keys.filter((k) => ids[k]);
  document.querySelectorAll('.slot').forEach((el, i) => {
    const k = S.desktop && S.plan !== 'pro' && keys[i] === 'khz' ? 'hz' : keys[i], idx = present.indexOf(k);
    const state = idx < 0 ? 'missing' : idx < done ? 'in' : idx === done ? 'going' : 'waiting';
    if (el.dataset.state !== state && state === 'in') M.inkSlot(el);
    el.dataset.state = state;
    el.querySelector('small').textContent = { in: 'in', going: 'going in', waiting: 'waiting', missing: 'not here' }[state];
  });
  const n = present.length;
  if ($('rack-count')) $('rack-count').textContent = `${done} of ${n} in`;
  if ($('rack-bar-label')) $('rack-bar-label').textContent = `${done} of ${n} plug-ins in`;
  $('rack-progress')?.style.setProperty('--p', String(n ? done / n : 0));
}

function renderDetail() {
  const id = S.selected, c = card(id), F = $('focus'), T = $('treatbar');
  if (!c) { F.innerHTML = ''; T.innerHTML = ''; return; }
  const on = S.active[id] != null, na = unavailable(id), pro = S.plan === 'pro', P = problems(), rank = P.indexOf(c) + 1;
  const head = `<div class="detail__eyebrow"><span class="mono">${rank} of ${P.length}</span>${sevSvg(c.level, true)}</div>
    <h2 class="detail__title">${esc(c.title)}</h2><div class="detail__evidence">${esc(detailEvidence(id))}</div>`;
  const blurb = na ? `${fix(id)} isn’t on this engine, so this can’t be treated here. The other treatments work as normal. Install it and reopen to treat this one.` : BLURB[id];
  const showTune = pro && S.tune && on;
  const changed = `<dl class="changed" id="changed"></dl>`;
  if (wide()) {
    F.dataset.mode = 'detail-wide';
    const moments = id === 'sibilance' ? `<table class="moments"><thead><tr><th>Moment</th><th>Before</th><th>Reduced by</th><th>After</th></tr></thead><tbody id="moments"></tbody></table>` : '';
    F.innerHTML = `<div class="bands"><div class="band-a"><div class="before-after"><div><span class="lbl muted">As recorded</span><div class="drawing" id="drawing-before"></div></div>
      <div><span class="lbl" id="after-label"></span><div class="drawing" id="drawing"></div></div></div>
      <div class="detail">${head}<p class="detail__blurb">${esc(blurb)}</p></div></div><div class="band-b">${moments}${changed}</div></div>`;
  } else {
    F.dataset.mode = 'detail';
    F.innerHTML = `<div class="drawing-col"><div class="drawing" id="drawing"></div><div class="drawing__hint" id="hint"></div></div>
      <div class="detail">${head}${showTune ? '<div class="tune" id="tune"></div>' : `<p class="detail__blurb">${esc(blurb)}</p>${changed}`}</div>`;
  }
  const end = na ? `<button class="treatbar__end" data-tone="ink" data-install>${ICON.ext}How to install</button>`
    : pro ? `<button class="treatbar__end" data-tone="ink" data-tune>${S.tune ? `${ICON.caret}Hide Fine-tune` : `${ICON.caret.replace('M2.5 7.5 6 4l3.5 3.5', 'M2.5 4.5 6 8l3.5-3.5')}Fine-tune`}</button>`
    : `<button class="treatbar__end" data-open-pro data-pencil>${ICON.lock}Fine-tune · Pro</button>`;
  T.innerHTML = `<div class="treatbar__plugin"><small>${na ? 'Needs' : on ? 'Treated with' : 'Will use'}</small><b>${na ? fix(id).replace('Compressor', 'Comp') : fix(id)}</b></div>
    <div class="amount" id="amount"><div class="amount__labels"><span>Gentle</span><output id="amount-out"></output><span>Firm</span></div>
    <input type="range" min="0" max="100" step="1" id="amount-input" aria-label="${esc(c.title)} amount"></div>${end}`;
  if (showTune) renderTune();
  wireAmount();
  updateDetail();
}

let handleWired = null;
function updateDetail() {
  const id = S.selected, c = card(id); if (!c || body.dataset.state !== 'results') return;
  const on = S.active[id] != null, na = unavailable(id), a = amountOf(id), pctA = Math.round(a * 100), cmp = S.compare;
  const r = D.render($('drawing'), { id, card: c, m: S.m, overview: S.overview, amount: a, treated: on, compare: cmp, handle: !na, reference: na });
  if ($('drawing-before')) D.render($('drawing-before'), { id, card: c, m: S.m, overview: S.overview, amount: a, treated: false, handle: false, reference: na });
  if ($('after-label')) $('after-label').textContent = on ? `Treated · ${pctA}%` : `Treated · starts at ${pctA}%`;
  if (r.handleEl && handleWired !== r.handleEl) wireHandle(r.handleEl, r), (handleWired = r.handleEl);
  if ($('hint')) $('hint').textContent = na ? 'Shown for reference. This one stays in pencil.' : D.hint(id, on, cmp);
  const ch = $('changed');
  if (ch) ch.innerHTML = stats(id, on, cmp).map(([k, v, s]) => `<div><dt>${k}</dt><dd>${esc(v)}<small>${esc(s)}</small></dd></div>`).join('');
  const mo = $('moments');
  if (mo) mo.innerHTML = (S.m.sibilantMoments || []).map((s) => {
    const red = on ? G.deEssDb(a) + (s.db - D.sibMax(S.m)) * 2.5 : 0;
    return `<tr><td>${s.start.toFixed(2)} s</td><td>${mi(s.db.toFixed(2))} dBFS</td><td>${on ? `${f1(-red)} dB` : '—'}</td><td>${f1(s.db - red)} dBFS</td></tr>`;
  }).join('');
  const am = $('amount'), inp = $('amount-input'), out = $('amount-out');
  if (am && inp) {
    const locked = c.id === 'loud' && S.plan !== 'pro';
    am.dataset.state = na ? 'unavailable' : locked ? 'locked' : on ? (am.dataset.state === 'dragging' ? 'dragging' : 'on') : 'waiting';
    if (document.activeElement !== inp) inp.value = String(pctA);
    inp.style.setProperty('--pct', `${pctA}%`);
    inp.disabled = na || locked;
    inp.setAttribute('aria-valuetext', `${pctA}%`);
    out.textContent = na ? 'unavailable' : locked ? 'Pro' : on ? `${pctA}%` : `starts at ${pctA}%`;
  }
}

function renderTune() {
  const el = $('tune'), slot = S.slots[VocalLogic.treatment(S.selected).plugin]; if (!el) return;
  const t = VocalLogic.treatment(S.selected), params = slot?.params || [];
  const mapped = t.settings(S.m, amountOf(S.selected)).map((s) => VocalLogic.findParam(params, s.match)).filter(Boolean);
  const list = (mapped.length ? [...new Set(mapped)] : params.slice(0, 4)).slice(0, 5);
  el.innerHTML = `<div class="tune__head"><b>Fine-tune</b><small>live from the plug-in</small></div>` + list.map((p, i) => {
    const vals = p.displayValues?.value, isEnum = p.discrete?.value && Array.isArray(vals) && vals.length > 1 && vals.length <= 4;
    const ctl = isEnum ? `<div class="seg">${vals.map((v, j) => `<button data-p="${i}" data-step="${j}" aria-pressed="${p.display.value === v}">${esc(v)}</button>`).join('')}</div>`
      : `<div class="param__rail" style="--v:${p.normalized.value ?? 0}"><i></i><b></b></div>`;
    return `<div class="param" data-p="${i}"><span class="param__k">${esc(p.name.value || '')}</span>${ctl}<span class="param__v mono">${esc(p.display.value || '')}</span></div>`;
  }).join('');
  list.forEach((p, i) => {
    const row = el.querySelector(`.param[data-p="${i}"]`);
    tuneBindings.on(p.display, () => { row.querySelector('.param__v').textContent = p.display.value || ''; row.querySelector('.param__rail')?.style.setProperty('--v', String(p.normalized.value ?? 0)); });
    row.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => p.normalized.set(+b.dataset.step / Math.max(1, p.displayValues.value.length - 1))));
  });
}

// ───────── whole-screen render ─────────
function setState(st) {
  body.dataset.state = st;
  if (st !== 'results') { S.compare = false; body.dataset.compare = 'off'; }
  renderAll();
}
function renderAll() {
  renderTop(); renderHealth(); renderSidebar(); renderHead(); renderWave(); renderTransport(); renderFocus();
}
// After a switch or amount change: values only (no rebuild of the focus, so a drag survives).
function refreshValues() {
  renderTop(); renderHealth(); renderHead(); renderWave(); updateDetail();
  document.querySelectorAll('#cards .row').forEach((row) => {
    const id = row.dataset.id, on = S.active[id] != null, ev = evidence(id, on);
    row.querySelector('.row__evidence').textContent = ev;
    row.setAttribute('aria-label', `${card(id).title}, ${card(id).level}, ${ev}`);
    row.querySelector('.switch').setAttribute('aria-checked', String(on));
  });
  const sc = document.querySelector('.session-card');
  if (sc) renderSidebar();
}

// ───────── engine ─────────
async function connect() {
  // Hosted on Universe the page has no eject meta tags: boot the web engine published beside it.
  const choice = VocalLogic.engineChoice(location, { hasEngineMeta: !!document.querySelector('meta[name="luna-engine"]') });
  if (choice) {
    const engineUrl = await VocalLogic.latestEngineUrl(async (url) => {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.json();
    });
    S.luna = await Luna.connect({ engine: 'wasm', engineUrl });
  } else {
    for (;;) {
      try { S.luna = await Luna.connect(); break; } catch (e) { await new Promise((r) => setTimeout(r, 1500)); }
    }
  }
  const luna = S.luna;
  body.dataset.host = luna.engine === 'luna' ? 'luna' : 'browser';
  Luna.bindShortcuts(luna);
  await luna.sessions.ready();
  if (luna.engine === 'wasm') S.session = luna.sessions.current() ?? (await luna.sessions.create({ name: 'Vocal Doctor' }));
  else {
    S.session = luna.sessions.current();
    const follow = () => {
      const next = luna.sessions.current();
      if (next === S.session) return;
      S.session = next; resetTrack();
      setState(S.session ? 'idle' : 'blocked');
    };
    luna.sessions.focused.onChange(follow); luna.sessions.items.onChange(follow);
  }
  if (S.session) await S.session.ready();
  try { S.pluginIds = await VocalLogic.resolvePlugins(luna); } catch (e) { console.warn(e); }
  // Spark licences: LUNA reports `authorized` per plug-in. Follow it, so subscribing while the
  // Add On is open is spotted without a reload.
  if (luna.engine === 'luna') {
    try {
      await luna.plugins.watch({ recursive: true }).ready;
      luna.plugins.onAnyChange(() => {
        const had = S.spark.hasSpark; checkSpark();
        if (!had && S.spark.hasSpark && S.plan !== 'pro') toast('Spark’s in. Go Pro to hear it.', 'pro');
      }, { props: ['authorized', 'installed'] });
    } catch (e) { console.warn(e); }
  }
  checkSpark();
  if (luna.engine !== 'luna' && localStorage.getItem(WEB_PRO_KEY) === '1') { S.plan = 'pro'; body.dataset.plan = 'pro'; }
  // Desktop LUNA lists none of the web engine's standalone plug-ins; its free set is LUNA Channel.
  S.desktop = luna.engine === 'luna' && Object.keys(S.pluginIds).length === 0 && !!luna.plugins.byId?.(VocalLogic.CHANNEL.ID);
  setState(S.session ? 'idle' : 'blocked');
  S.ready = true;
  if (S.pending) { const f = S.pending; S.pending = null; take(f); }
}

async function decode(file) {
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  return new Off(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
}
async function loadTestSinger() {
  const r = await fetch('audio/test-singer.wav');
  return new File([await r.blob()], 'lead-vocal-verse-1.wav', { type: 'audio/wav' });
}

async function take(file) {
  // A vocal picked while the web engine is still booting waits for it rather than vanishing.
  if (file && !S.ready) { S.pending = file; return toast('Warming up the engine. Your vocal goes in the moment it’s ready.'); }
  if (!file || S.busy || !S.session) return;
  S.busy = true;
  S.luna.wasm?.resumeAudio().catch(() => {});
  try {
    if (S.playing) await S.session.transport.stop();
    await removeTrack();
    let audio;
    const t0 = performance.now();
    try { audio = await decode(file); } catch (e) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      S.badFile = { name: file.name, size: file.size, codec: { m4a: 'AAC (unsupported)', aac: 'AAC (unsupported)', ogg: 'Vorbis (unsupported)', opus: 'Opus (unsupported)' }[ext] || `${ext.toUpperCase() || 'Unknown'} (unreadable)` };
      S.file = undefined; S.m = undefined; S.cards = [];
      setState('error'); M.shake($('results')); $('choose-another')?.focus();
      return;
    }
    const ch = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    S.file = file; S.m = VocalAnalysis.analyse(ch, audio.sampleRate); S.overview = VocalAnalysis.overview(ch, 120);
    S.cards = VocalLogic.diagnose(S.m).map((c) => ({ ...c, title: c.title.replace(/'/g, '’') }));
    S.checkedIn = (performance.now() - t0) / 1000;
    S.active = {}; S.amounts = {}; S.toasted.clear(); S.tune = false; S.levelMatch.reset();
    S.diag = G.health(S.cards, {}); S.sec = 0; S.selected = problems()[0]?.id;
    await examine();
    // Placing: upload, track, rack. Progress comes from the real buildChain.
    S.rack.done = 0; setState('placing');
    S.track = await VocalLogic.placeVocal(S.session, file, { stereo: audio.numberOfChannels > 1, durationSeconds: audio.duration });
    await S.track.loadStrip();
    const queue = []; let shown = 0;
    const pump = setInterval(() => { if (queue.length) { S.rack.done = queue.shift(); renderRack(); shown = S.rack.done; } }, 140);
    const build = S.desktop && S.plan !== 'pro' ? (cb) => VocalLogic.buildChannel(S.session, S.track, cb) : (cb) => VocalLogic.buildChain(S.session, S.track, chainIds(), cb);
    const chain = await build((done) => { for (let i = (queue.at(-1) ?? shown) + 1; i <= done; i++) queue.push(i); });
    while (queue.length) await new Promise((r) => setTimeout(r, 60));
    clearInterval(pump);
    await new Promise((r) => setTimeout(r, 200));
    S.slots = chain.slots; S.missing = chain.missing;
    if (new URLSearchParams(location.search).has('debug')) showDebug();
    followTrack();
    const clean = problems().length === 0;
    setState(clean ? 'clean' : 'results');
    document.querySelectorAll('#cards .switch').forEach((s) => M.fadeIn(s));
    if (clean) { M.ticksIn([...document.querySelectorAll('#fine .tick')]); M.stamp($('all-clear'), -12, -4, 1.4, true); }
    const missingIds = problems().filter((c) => unavailable(c.id));
    if (S.missing.length && missingIds.length) toast(`${S.missing.length} plug-in${S.missing.length === 1 ? '' : 's'} missing. ${missingIds[0].title} can’t be treated here.`, 'problem');
  } catch (e) {
    console.error(e);
    toast('Something went wrong putting that on a track. Try again.', 'problem');
    setState('idle');
  } finally { S.busy = false; }
}

// The examination: the scan runs at the analysis pace (minimum 1.2 s); readings tick in, rows are dealt worst first.
async function examine() {
  S.exam = { p: 0, rows: 0, readings: 0 };
  setState('listening');
  const P = problems(), marks = [...document.querySelectorAll('#marks .sting-mark')], stage = document.querySelector('.scan');
  marks.forEach((mk) => (mk.style.opacity = '0'));
  let lastRows = 0, lastReadings = 0;
  await M.scan(stage, S.checkedIn * 1000, (p) => {
    S.exam.p = p;
    marks.forEach((mk) => { const x = parseFloat(mk.style.left) / 100; if (mk.style.opacity === '0' && p >= x) { mk.style.opacity = ''; M.pop(mk); } });
    S.exam.readings = Math.floor(p * READINGS.length + 0.01);
    S.exam.rows = Math.min(P.length, Math.floor(p * (P.length + 1)));
    if (S.exam.rows !== lastRows) { lastRows = S.exam.rows; renderSidebar(); const rows = document.querySelectorAll('#cards .row:not([data-pending])'); M.deal([rows[rows.length - 1]].filter(Boolean)); }
    if (S.exam.readings !== lastReadings) { lastReadings = S.exam.readings; renderReadings(); }
    renderHead();
  });
  S.exam.rows = P.length; S.exam.readings = READINGS.length;
}

function followTrack() {
  for (const u of releases.splice(0)) u();
  const t = S.session.transport, tl = S.session.musical.timeline;
  const onLoc = () => { try { S.sec = tl.seconds(t.location.value?.tick ?? 0); S.secAt = performance.now(); } catch {} if (!S.playing) paintPosition(); };
  const onPlay = () => { S.playing = t.playing.value === true; renderHead(); renderTransport(); if (S.playing) loop(); };
  releases.push(t.location.onChange(onLoc), t.playing.onChange(onPlay));
  const meter = S.track.meter;
  releases.push(meter.onChange(() => { S.level = meter.max; if (Object.keys(S.active).length) S.levelMatch.feed(S.level, S.compare, S.offset); }));
  onLoc(); onPlay();
}
let looping = false;
function loop() {
  if (looping) return; looping = true;
  const marks = () => [...document.querySelectorAll('#marks .sting-mark')];
  let prev = S.sec;
  const frame = (now) => {
    if (!S.playing || !S.m) { looping = false; paintPosition(); return; }
    const sec = Math.min(S.m.duration, S.sec + (now - S.secAt) / 1000);
    const saved = S.sec; S.sec = sec; paintPosition(); S.sec = saved;
    (S.m.sibilantMoments || []).forEach((mk, i) => { if (prev < mk.start && sec >= mk.start) { const el = marks()[i]; if (el) M.pulse(el); } });
    prev = sec;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
async function playFrom(sec) {
  const t = S.session.transport;
  S.luna.wasm?.resumeAudio().catch(() => {});
  if (t.playing.value) await t.stop();
  await t.playStart.set(Math.round(S.session.musical.timeline.tickAtSeconds(Math.max(0, sec))));
  await t.play();
}
async function removeTrack() {
  for (const u of releases.splice(0)) u();
  if (S.track && !S.track.disposed) { try { await S.session.deleteTracks([S.track.id]); } catch (e) { console.warn(e); } }
  S.track = undefined; S.slots = {};
}
function resetTrack() { for (const u of releases.splice(0)) u(); S.track = undefined; S.slots = {}; S.file = undefined; S.m = undefined; S.cards = []; S.active = {}; }

// ?debug=1: every plug-in's real parameter names and values, plus the raw measurements.
function showDebug() {
  const pre = document.getElementById('debug') || Object.assign(document.createElement('pre'), { id: 'debug' });
  Object.assign(pre.style, { position: 'fixed', right: '8px', bottom: '8px', maxHeight: '60vh', overflow: 'auto', zIndex: 50, background: 'var(--iw-cel)', color: 'var(--iw-ink)', font: '10px var(--iw-font-data)', padding: '8px', border: '1.5px solid var(--iw-ink)', borderRadius: '8px' });
  const lines = VocalLogic.CHAIN.flatMap((c) => [`${c.name} (${S.pluginIds[c.key] ?? 'not found'})`, ...(S.slots[c.key]?.params || []).map((p) => `  ${p.name.value} = ${p.display.value} [${p.normalized.value?.toFixed?.(3)}]`)]);
  pre.textContent = [...lines, '', JSON.stringify(S.m, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v), 1)].join('\n');
  document.body.appendChild(pre);
}

// ───────── interactions ─────────
async function toggle(id, sw) {
  const on = S.active[id] != null;
  if (!on) {
    const ok = VocalLogic.canTreat(id, new Set(Object.keys(S.active)), S.plan);
    if (!ok.ok) return ok.reason === 'pro' ? openPro() : freeLimit(id, sw);
    if (unavailable(id)) return;
  }
  const amount = amountOf(id);
  if (on) delete S.active[id]; else S.active[id] = amount;
  sw.setAttribute('aria-checked', String(!on));
  if (on) M.switchOff(sw); else await M.switchOn(sw);
  try {
    const r = await VocalLogic.setTreatment(S.session, S.slots, id, S.m, !on, amount);
    if (r?.unavailable) throw new Error('unavailable');
  } catch (e) {
    console.warn(e);
    if (on) S.active[id] = amount; else delete S.active[id];
    sw.setAttribute('aria-checked', String(on));
    refreshValues();
    return toast(`${fix(id)} couldn’t switch on. Try again.`, 'problem');
  }
  await new Promise((r) => setTimeout(r, 60));
  if (S.compare) await endCompare();
  if (id === S.selected) { renderDetail(); } else refreshValues();
  refreshValues();
  if (!on && !S.toasted.has(id)) { S.toasted.add(id); toast(toastFor(id)); }
}

// Free limit (§5.10): the knob refuses, the callout offers a swap.
function freeLimit(id, sw) {
  closeCallout();
  const row = sw.getBoundingClientRect();
  const lines = document.createElement('div');
  lines.className = 'shake-lines'; lines.innerHTML = '<svg viewBox="0 0 62 18"><path d="M4 2q-4 7 0 14m5-12q-3 5 0 10m44-10q3 5 0 10m5-12q4 7 0 14"/></svg>';
  Object.assign(lines.style, { position: 'fixed', left: `${row.left + row.width / 2 - 31}px`, top: `${row.top + row.height / 2 - 9}px` });
  document.body.appendChild(lines);
  M.refuse(sw, lines);
  setTimeout(() => lines.remove(), 500);
  const c = document.createElement('div');
  c.className = 'callout'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Free limit');
  const on = Object.keys(S.active).filter((k) => k !== 'loud');
  c.innerHTML = `<h3>That’s three on the go.</h3><p>Free treats three problems at once. Switch one off to make room for ${esc(card(id).title)}, or go Pro and treat all eight.</p>
    <div class="swap">Swap out ${on.map((k) => `<button data-swap="${k}">${SHORT[k]}</button>`).join('')}</div>
    <div class="callout__actions"><button class="btn btn--primary" data-open-pro>Treat all eight with Pro</button><button class="btn btn--quiet" data-close>Not now</button></div>`;
  document.body.appendChild(c);
  const h = c.offsetHeight, top = row.top + row.height / 2;
  Object.assign(c.style, { position: 'fixed', left: `${row.right + 14 + 12}px`, top: `${Math.max(8, top - h / 2)}px` });
  c.style.setProperty('--tail-y', `${top - Math.max(8, top - h / 2) - 7}px`);
  requestAnimationFrame(() => c.setAttribute('data-on', ''));
  c.querySelector('[data-swap]')?.focus();
  callout = { el: c, sw };
  c.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.swap) {
      closeCallout();
      const old = document.querySelector(`#cards .row[data-id="${b.dataset.swap}"] .switch`);
      if (old) await toggle(b.dataset.swap, old);
      await toggle(id, document.querySelector(`#cards .row[data-id="${id}"] .switch`));
    } else if (b.dataset.close != null) closeCallout(true);
  });
}
let callout;
function closeCallout(refocus) { if (!callout) return; callout.el.remove(); if (refocus) callout.sw.focus(); callout = undefined; }

// Pro sheet (§5.11)
function openPro() {
  closeCallout();
  document.querySelector('.pro-sheet')?.remove(); document.querySelector('.scrim')?.remove();
  checkSpark();
  const sp = S.spark, web = !sp.canRun, mine = sp.hasSpark, n = sp.licensed;
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const sh = document.createElement('div'); sh.className = 'pro-sheet'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-labelledby', 'pro-title');
  const dash = '<span class="pencil-dash"></span>';
  // LUNA: Pro is the Spark plug-ins. Web: Spark doesn't run in a browser yet, so Pro is every
  // treatment at once (plus loudness, Fine-tune, prescriptions) for Spark subscribers.
  const rows = web
    ? [['Treatments on at once', '<span class="mono free">3</span>', '<span class="mono">all 8</span>'], ['Demo loudness · Precision Maximizer 2', dash, ICON.check],
      ['Fine-tune: the plug-in’s own controls', dash, ICON.check], ['Prescriptions: save a fix, apply it to the next take', dash, ICON.check], ['The Spark plug-ins, in LUNA on your computer', dash, ICON.check]]
    : [['Treated with', `<span class="mono free">${S.desktop ? 'LUNA Channel' : 'Precision'}</span>`, '<span class="mono">Spark</span>'], ['Treatments on at once', '<span class="mono free">3</span>', '<span class="mono">all 8</span>'],
      ['Demo loudness · Precision Maximizer 2', dash, ICON.check], ['Fine-tune: the plug-in’s own controls', dash, ICON.check], ['Prescriptions: save a fix, apply it to the next take', dash, ICON.check]];
  const lede = web
    ? 'Pro treats every problem at once, with the real plug-in controls underneath. It comes with Spark, Universal Audio’s plug-in subscription, so you also get the Spark plug-ins in LUNA.'
    : 'Pro runs the same treatments through Spark: Universal Audio’s classic hardware, for a fix that sounds even better. All eight at once, and the real plug-in controls underneath.';
  const primary = mine ? '<button class="btn btn--primary" data-unlock>Use Spark</button>' : '<button class="btn btn--primary" data-offer>Get Spark Monthly</button>';
  const secondary = web ? '<button class="btn btn--secondary" data-web-pro>I have Spark</button>' : '<button class="btn btn--secondary" data-close>Not now</button>';
  const fine = web ? 'Opens uaudio.com with Spark Monthly in the cart. Already subscribed? Choose I have Spark.'
    : mine ? `${n} Spark plug-in${n === 1 ? '' : 's'} on this computer. Same treatments, through the classics.`
    : 'Opens uaudio.com in your browser with Spark Monthly in the cart. Come back and Vocal Doctor spots it by itself.';
  sh.innerHTML = `<h2 id="pro-title">Ink the lot.</h2><p>${lede}</p>
    <table class="pro-table"><thead><tr><th></th><th>Free</th><th><span class="stamp">Pro</span></th></tr></thead><tbody>${rows.map(([k, f, p]) => `<tr><td>${k}</td><td>${f}</td><td>${p}</td></tr>`).join('')}</tbody></table>
    <div class="pro-sheet__actions">${primary}${secondary}${web ? '<button class="btn btn--quiet" data-close>Not now</button>' : ''}</div>
    <div class="pro-sheet__fine">${fine}</div>`;
  document.body.append(scrim, sh);
  const back = document.activeElement;
  const close = () => { scrim.remove(); sh.remove(); document.removeEventListener('keydown', trap, true); back?.focus?.(); };
  const trap = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') { const f = [...sh.querySelectorAll('button')]; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
  };
  document.addEventListener('keydown', trap, true);
  scrim.onclick = close;
  sh.querySelector('[data-close]').onclick = close;
  sh.querySelector('[data-web-pro]')?.addEventListener('click', async () => {
    close();
    await M.inkSweep([...document.querySelectorAll('[data-pencil]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }));
    localStorage.setItem(WEB_PRO_KEY, '1');
    S.plan = 'pro'; body.dataset.plan = 'pro';
    renderAll();
    M.stamp($('pro-stamp'), -8, -3, 1.3);
    toast('Pro’s inked in. All eight switches are yours.', 'pro');
  });
  sh.querySelector('[data-offer]')?.addEventListener('click', async () => {
    const link = VocalLogic.offerLink();
    close();
    try { await VocalLogic.openOffer(S.luna, link.url); toast('Spark Monthly is in your basket at uaudio.com.', 'pro'); }
    catch (e) { console.warn(e); toast('Couldn’t open your browser. Try again.', 'problem'); }
  });
  sh.querySelector('[data-unlock]')?.addEventListener('click', async () => {
    close();
    const pencils = [...document.querySelectorAll('[data-pencil]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; });
    await M.inkSweep(pencils);
    S.plan = 'pro'; body.dataset.plan = 'pro';
    if (S.track) {
      try {
        const chain = await VocalLogic.swapChain(S.session, S.track, S.slots, chainIds(), S.m, S.active);
        S.slots = chain.slots; S.missing = chain.missing;
      } catch (e) { console.warn(e); toast('Spark wouldn’t load on this track. Try again.', 'problem'); }
    }
    renderAll();
    M.stamp($('pro-stamp'), -8, -3, 1.3);
    toast('Pro’s inked in. Every treatment now runs through Spark.', 'pro');
  });
  sh.querySelector('[data-unlock], [data-offer]').focus();
  sh.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
}

// Compare (§7.4)
async function startCompare() {
  if (S.compare || body.dataset.state !== 'results' || !S.track) return;
  S.compare = true; body.dataset.compare = 'on';
  S.offset = S.levelMatch.offsetDb();
  M.press($('compare'));
  renderHealth.instant = true; renderHealth(); renderHealth.instant = false; renderHead(); renderTransport(); renderWave(); updateDetail();
  $('health-live').setAttribute('aria-label', 'Playing the original, level-matched');
  await VocalLogic.compare(S.session, S.track, S.slots, Object.keys(S.active), true, S.offset);
}
async function endCompare() {
  if (!S.compare) return;
  S.compare = false; body.dataset.compare = 'off';
  M.release($('compare'));
  renderHealth.instant = true; renderHealth(); renderHealth.instant = false; renderHead(); renderTransport(); renderWave(); updateDetail();
  if (S.track) await VocalLogic.compare(S.session, S.track, S.slots, Object.keys(S.active), false, 0);
}

// Amount: slider and drawing handle are one control (§7.2). Engine writes at most once a frame.
let retunePending = false;
function setAmount(id, a) {
  a = Math.max(0, Math.min(1, a));
  if (S.active[id] != null) S.active[id] = a; else S.amounts[id] = a;
  refreshValues();
  if (S.active[id] != null && !retunePending) {
    retunePending = true;
    requestAnimationFrame(() => { retunePending = false; VocalLogic.retune(S.session, S.slots, id, S.m, S.active[id]).catch((e) => console.warn(e)); });
  }
}
function wireAmount() {
  const inp = $('amount-input'); if (!inp) return;
  inp.oninput = () => setAmount(S.selected, +inp.value / 100);
  inp.onpointerdown = () => { $('amount').dataset.state = 'dragging'; };
  inp.onpointerup = () => updateDetail();
}
function wireHandle(h, info) {
  let start, a0;
  h.onpointerdown = (e) => { h.setPointerCapture(e.pointerId); start = info.axis === 'x' ? e.clientX : e.clientY; a0 = amountOf(S.selected); h.setAttribute('data-dragging', ''); e.preventDefault(); };
  h.onpointermove = (e) => {
    if (start == null) return;
    const d = (info.axis === 'x' ? e.clientX : e.clientY) - start, span = info.axis === 'x' ? 300 : 188;
    setAmount(S.selected, a0 + (info.dir * d) / span);
  };
  h.onpointerup = h.onpointercancel = () => { start = null; h.removeAttribute('data-dragging'); };
  h.onkeydown = (e) => {
    const k = e.key, s = e.shiftKey ? 0.01 : 0.05, a = amountOf(S.selected);
    const v = { ArrowRight: a + s, ArrowUp: a + s, ArrowLeft: a - s, ArrowDown: a - s, Home: 0, End: 1 }[k];
    if (v == null) return;
    e.preventDefault(); setAmount(S.selected, v);
  };
}

function select(id) {
  if (!id || id === S.selected) return;
  S.selected = id; S.tune = false; handleWired = null;
  document.querySelectorAll('#cards .row').forEach((r) => r.setAttribute('aria-selected', String(r.dataset.id === id)));
  renderDetail(); M.crossfade($('focus'));
}

// ───────── events ─────────
document.addEventListener('click', async (e) => {
  const t = e.target;
  const sw = t.closest('.switch');
  if (sw) {
    e.stopPropagation();
    if (sw.hasAttribute('data-busy') || sw.getAttribute('aria-disabled') === 'true') return;
    const id = sw.closest('[data-id]')?.dataset.id || sw.dataset.id;
    return toggle(id, sw);
  }
  const row = t.closest('#cards .row:not([data-pending])');
  if (row && body.dataset.state === 'results') return select(row.dataset.id);
  if (t.closest('[data-open-pro]')) return openPro();
  if (t.closest('[data-choose]')) return $('file').click();
  if (t.closest('[data-borrow]')) return take(await loadTestSinger());
  if (t.closest('[data-new]')) return newVocal();
  if (t.closest('[data-tune]')) { S.tune = !S.tune; return renderDetail(); }
  if (t.closest('[data-install]')) return toast(`Install ${fix(S.selected)} from Universal Audio, then reopen Vocal Doctor.`, 'problem');
  if (t.closest('[data-treat-loud]')) { S.active.loud ? delete S.active.loud : (S.active.loud = amountOf('loud')); await VocalLogic.setTreatment(S.session, S.slots, 'loud', S.m, !!S.active.loud, amountOf('loud')); return toast(toastFor('loud')); }
  if (t.closest('[data-save-rx]')) return S.plan === 'pro' ? saveRx() : openPro();
  if (callout && !t.closest('.callout')) closeCallout();
});
$('another').onclick = () => newVocal();
$('try-pro').onclick = () => openPro();
$('save-rx').onclick = () => saveRx();
$('apply-rx').onclick = async () => {
  const saved = JSON.parse(localStorage.getItem(RX_KEY) || '[]');
  if (!saved.length) return toast('No saved prescription yet.', 'problem');
  for (const [id, a] of saved) {
    if (!card(id) || S.active[id] != null || unavailable(id)) continue;
    S.active[id] = a;
    await VocalLogic.setTreatment(S.session, S.slots, id, S.m, true, a);
  }
  renderAll(); toast(`Prescription applied: ${saved.length} treatments.`);
};
function saveRx() {
  const on = Object.entries(S.active);
  localStorage.setItem(RX_KEY, JSON.stringify(on));
  toast(`Prescription saved: ${on.length} treatments.`);
}
async function newVocal() {
  if (S.playing) await S.session.transport.stop();
  await removeTrack(); resetTrack(); setState('idle');
}
$('file').onchange = () => take($('file').files[0]);
$('play').onclick = async () => {
  const t = S.session?.transport; if (!t) return;
  S.luna.wasm?.resumeAudio().catch(() => {});
  if (t.playing.value) await t.stop(); else await t.play();
};
$('stage').onpointerdown = (e) => {
  if (!S.m || !['results', 'clean'].includes(body.dataset.state)) return;
  const r = $('stage').getBoundingClientRect(), seek = (ev) => playFrom(((ev.clientX - r.left) / r.width) * S.m.duration);
  seek(e);
  $('stage').setPointerCapture(e.pointerId);
  $('stage').onpointermove = (ev) => { if (ev.buttons) { S.sec = ((ev.clientX - r.left) / r.width) * S.m.duration; paintPosition(); } };
  $('stage').onpointerup = (ev) => { $('stage').onpointermove = null; seek(ev); };
};
$('compare').onpointerdown = () => startCompare();
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('compare').addEventListener(ev, () => endCompare()));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCallout(true);
  if ((e.key === 'c' || e.key === 'C') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.target.closest?.('input,textarea')) { e.preventDefault(); startCompare(); }
  if (['ArrowUp', 'ArrowDown'].includes(e.key) && e.target.closest?.('#cards')) {
    e.preventDefault();
    const P = problems(), i = P.findIndex((c) => c.id === S.selected), n = P[Math.max(0, Math.min(P.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    select(n.id); document.querySelector(`#cards .row[data-id="${n.id}"]`)?.focus();
  }
});
addEventListener('keyup', (e) => { if (e.key === 'c' || e.key === 'C') endCompare(); });
addEventListener('blur', () => endCompare());
document.addEventListener('visibilitychange', () => document.hidden && endCompare());
addEventListener('resize', () => { if (body.dataset.state !== 'listening') { renderWave(); renderFocus(); } });

// Drop: the chart sheet is the drop target in idle, error and clean.
let dragDepth = 0;
const droppable = () => ['idle', 'error', 'clean', 'dragover'].includes(body.dataset.state) && (S.session || !S.ready);
const chart = $('results');
chart.addEventListener('dragenter', (e) => {
  if (!droppable() || !e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  if (dragDepth++ === 0) { S.before = body.dataset.state; setState('dragover'); }
});
chart.addEventListener('dragover', (e) => { if (droppable()) e.preventDefault(); });
chart.addEventListener('dragleave', () => { if (body.dataset.state === 'dragover' && --dragDepth <= 0) { dragDepth = 0; setState(S.before === 'dragover' ? 'idle' : S.before || 'idle'); } });
chart.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; if (droppable()) take(e.dataTransfer.files[0]); });

body.dataset.plan = S.plan;
renderAll();
connect();
