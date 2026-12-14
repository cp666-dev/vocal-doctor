// Vocal Doctor · Inkwell symptom drawings. Classic script; exposes window.InkwellDrawings.
// Every drawing is generated from the card, the measurements and the overview, in the design's
// 320 × 200 frame (scaled to 300 × 188 by CSS). Coordinates follow the design file.
(function () {
  'use strict';
  const G = window.InkwellGeometry;
  const NS = 'http://www.w3.org/2000/svg';
  const S = 300 / 320; // frame → CSS px

  const minus = (s) => String(s).replace(/-/g, '−');
  const db = (v, dp = 1) => minus((+v).toFixed(dp));
  const pct = (share) => { const v = share * 100; return (v < 1 ? v.toFixed(2) : v < 10 ? (Math.round(v * 10) / 10).toFixed(1) : Math.round(v)) + '%'; };
  const share = (dbRatio) => Math.pow(10, dbRatio / 10);

  const VERB = { noise: 'drag up', sibilance: 'pull down', mud: 'pull down', uneven: 'squeeze', dull: 'lift up', thin: 'fill out', dry: 'bloom', loud: 'push' };
  const AXIS = { dry: ['x', 1], sibilance: ['y', 1], mud: ['y', 1], uneven: ['y', 1], noise: ['y', -1], dull: ['y', -1], thin: ['y', -1], loud: ['y', -1] };

  const el = (tag, attrs) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`;
  const text = (x, y, s, fill = 'var(--iw-text-ink-muted)') =>
    `<text x="${x}" y="${y}" dominant-baseline="hanging" fill="${fill}" font-family="Azeret Mono, monospace" font-size="10">${s}</text>`;
  const ink = 'var(--iw-ink)';
  const path = (d, fill, stroke = ink, sw = 2, extra = '') => el('path', { d, fill, stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(extra ? { 'stroke-dasharray': extra } : {}) });
  const rect = (x, y, w, h, fill, extra = {}) => el('rect', { x, y, width: w, height: h, fill, ...extra });
  const ticks = (freqs) => freqs.map(([f, l]) => { const x = G.logX(f, 10, 300); return rect(x, 162, 1.5, 5, ink) + text(x - 8, 170, l); }).join('');
  const env = (amps, x, yc, W, half) => `<g transform="translate(${x} ${yc - half / 0.44 / 2})">${path(G.envelope(amps, W, half / 0.44), '__F__')}</g>`;

  // ── data helpers ──
  function amps(overview) { return G.ampsFromOverview(overview || []); }
  // The gap between two loud phrases: runs of amp ≤ 0.02 at least 3 columns long, scored by the
  // quieter of the loudest columns either side.
  function gapOf(a) {
    let best, score = -1;
    for (let i = 0; i < a.length; i++) {
      if (a[i] > 0.02) continue;
      let j = i; while (j < a.length && a[j] <= 0.02) j++;
      if (j - i >= 3 && i > 4 && j < a.length - 4) {
        const s = Math.min(Math.max(...a.slice(Math.max(0, i - 10), i)), Math.max(...a.slice(j, j + 10)));
        if (s > score) { score = s; best = [i, j]; }
      }
      i = j;
    }
    return best || [Math.floor(a.length / 2) - 2, Math.floor(a.length / 2) + 2];
  }
  function phrase(a) {
    let s = a.findIndex((v) => v > 0.03); if (s < 0) s = 0;
    let e = s; while (e < a.length && a[e] > 0.02) e++;
    return a.slice(Math.max(0, s - 1), Math.max(e, s + 6));
  }
  function words(a) {
    const out = [], n = 10, step = a.length / n;
    for (let i = 0; i < n; i++) {
      const w = a.slice(Math.floor(i * step), Math.max(Math.floor((i + 1) * step), Math.floor(i * step) + 1));
      const p = Math.max(...w, 1e-4);
      out.push(Math.max(-29, Math.min(0, 20 * Math.log10(p))));
    }
    return out;
  }

  // ── shared readings, also used by main.js ──
  const after = {
    noise: (m, a) => m.noiseFloorDb - 40 * a,
    sibilance: (m, a) => sibMax(m) - G.deEssDb(a),
    mud: (m, a) => share(m.mudDb) * (1 - 0.63 * a),
    uneven: (m, a) => Math.max(3, m.levelSpreadDb * (1 - 1.03 * a)),
    dull: (m, a) => share(m.airDb) * (1 + 10.3 * a),
    thin: (m, a) => a * 8.6,
    dry: (m, a) => (m.decaySeconds ?? 0.3) + a * 2.3,
    loud: (m, a) => Math.min(-1, m.loudDb + 32.5 * a),
  };
  function sibMax(m) { return Math.max(...(m.sibilantMoments || []).map((s) => s.db), -60); }

  // ── one builder per symptom: returns { shared, problem, fixed, hx, hy, value, label } ──
  const B = {
    noise(c, m, A, a) {
      const [g0, g1] = gapOf(A), pad = Math.max(6, Math.round((g1 - g0) * 1.4)), w0 = Math.max(0, g0 - pad), w1 = Math.min(A.length, g1 + pad);
      const win = A.slice(w0, w1), n = win.length - 1, gx0 = 10 + ((g0 - w0) / n) * 300, gx1 = 10 + ((g1 - 1 - w0) / n) * 300;
      const specks = (fill, op) => { let s = ''; for (let x = gx0 + 2; x < gx1 - 1; x += 5) for (const dy of [-9, -3, 4, 10]) s += el('circle', { cx: x.toFixed(1), cy: 100 + dy, r: 1.25, fill, opacity: op }); return s; };
      const line = (y, fill) => rect(gx0, y, gx1 - gx0, 2, fill);
      const body = env(win.map((v) => Math.max(v, 0.012)), 10, 100, 300, 60);
      const floor = Math.round(m.noiseFloorDb), aft = Math.round(after.noise(m, a)), ly = 84 - a * 16.5;
      return {
        problem: body.replace('__F__', 'var(--iw-cel-shade)') + specks(ink, 1) + line(84, 'rgb(20 19 18 / .33)') + text(gx0 - 8, 176, `gap · ${minus(floor)} dBFS`, 'var(--iw-sting-shade)'),
        fixed: body.replace('__F__', 'var(--iw-paint)') + specks('var(--iw-pencil)', 0.55) + line(ly, ink) + text(gx0 - 8, 176, `gap · ${minus(aft)} dBFS`, ink),
        shared: text(Math.max(222, gx0 + 100), 176, `${(m.gapSeconds ?? 0).toFixed(2)} s of gaps`),
        hx: (gx0 + gx1) / 2, hy: 22 + a * 24, hy0: 22,
        value: `${minus(-Math.round(a * 59))} dB`,
        label: (t) => t ? `Background noise: the gaps drop from ${floor} to ${aft} dBFS` : `Background noise: hiss at ${floor} dBFS between phrases`,
      };
    },
    sibilance(c, m, A, a, compare) {
      const mk = (c.markers && c.markers.length ? c.markers : m.sibilantMoments) || [];
      const n = mk.length, xs = mk.map((_, i) => (n === 1 ? 160 : 34 + (i * 252) / (n - 1)));
      const ceil = 28 + G.deEssDb(a) * 7.3;
      const labels = mk.map((s, i) => text(xs[i] - 14, 170, `${s.start.toFixed(2)}s`)).join('');
      const sting = (x) => path(`M${x - 12} 20l5-8m7 4l0-10m12 14l-5-8`, 'none', 'var(--iw-sting)');
      return {
        shared: rect(10, 160, 300, 2, ink) + labels,
        problem: xs.map((x) => path(G.spikePath(x, 160, 26), 'var(--iw-sting)') + sting(x)).join('') + rect(10, 28, 300, 2, 'rgb(20 19 18 / .2)'),
        fixed: xs.map((x) => path(G.spikePath(x, 160, 26), 'none', 'var(--iw-pencil)', 1.5, '3 3') + path(G.spikePath(x, 160, 26, ceil), 'var(--iw-paint)')).join('') + rect(10, ceil, 300, 2, ink),
        hx: 160, hy: ceil - 14, hy0: 14,
        value: `${minus(-Math.round(G.deEssDb(a)))} dB`, value0: '0 dB',
        label: (t) => t ? `Harsh S’s: ${n} peaks, reduced by ${Math.round(G.deEssDb(a))} decibels` : `Harsh S’s: ${n} peaks over the line`,
      };
    },
    mud(c, m, A, a) {
      const sev = c.severity ?? 0.5, bx = G.logX(200, 10, 300), bw = G.logX(500, 10, 300) - bx;
      const P = G.spectrumPath(G.SPECTRA.mud(sev, 0), 10, 300, 160, 150), F = G.spectrumPath(G.SPECTRA.mud(sev, a), 10, 300, 160, 150);
      const peak = (fn) => 160 - 150 * Math.max(...[200, 260, 320, 400, 500].map((f) => fn(f)));
      const before = share(m.mudDb), aft = after.mud(m, a);
      return {
        shared: rect(10, 160, 300, 2, ink) + ticks([[100, '100'], [200, '200'], [500, '500'], [2000, '2k'], [8000, '8k']]),
        problem: rect(bx, 10, bw, 150, 'rgb(242 84 45 / .13)') + path(P.area, 'var(--iw-cel-shade)') + text(bx + 2, 14, `${pct(before)} of the energy`, 'var(--iw-sting-shade)'),
        fixed: rect(bx, 10, bw, 150, 'rgb(255 210 63 / .2)') + path(P.line, 'none', 'var(--iw-pencil)', 1.5) + path(F.area, 'var(--iw-paint)') + text(bx + 2, 14, `${pct(before)} → ${pct(aft)} of the energy`, ink),
        hx: bx + bw / 2, hy: peak(G.SPECTRA.mud(sev, a)) - 28, hy0: peak(G.SPECTRA.mud(sev, 0)) - 28,
        value: `${minus(-(a * 7.5).toFixed(1))} dB`,
        label: (t) => t ? `Muddy: low-mid share down from ${pct(before)} to ${pct(aft)}` : `Muddy: ${pct(before)} of the energy sits at 200 to 500 hertz`,
      };
    },
    uneven(c, m, A, a) {
      const d = words(A), loud = d.filter((v) => v >= -12).sort((x, y) => x - y), top = loud.length ? loud[Math.floor(loud.length / 2)] : -7;
      const by = 160 - 4.4 * (top + 30), x = (i) => 18 + i * 29.5, h = (v) => 4.4 * (v + 30);
      const bar = (i, v, fill, stroke = ink, sw = 2, dash = '') => path(`M${x(i)} 160V${(170 - h(v)).toFixed(1)}a10 10 0 0 1 20 0V160`, fill, stroke, sw, dash);
      const spread = Math.round(m.levelSpreadDb), aft = Math.round(after.uneven(m, a));
      return {
        shared: rect(10, 160, 300, 2, ink) + rect(10, by, 300, 22, 'rgb(255 210 63 / .25)'),
        problem: d.map((v, i) => bar(i, v, v < -12 ? 'var(--iw-sting)' : 'var(--iw-cel-shade)')).join('') + text(10, 170, `loud vs quiet: ${spread} dB`, 'var(--iw-sting-shade)'),
        fixed: d.map((v, i) => bar(i, v, 'none', 'var(--iw-pencil)', 1.5, '3 3') + bar(i, G.evenWord(v, a), 'var(--iw-paint)')).join('') + text(10, 170, `spread ${spread} → ${aft} dB`, ink),
        hx: 258, hy: by - 29 + a * 12.7, hy0: by - 29,
        value: `${(1 + a * 3.5).toFixed(1)} : 1`,
        label: (t) => t ? `Uneven level: ten words pulled from ${spread} to ${aft} decibels apart` : `Uneven level: loud and quiet words ${spread} decibels apart`,
      };
    },
    dull(c, m, A, a) {
      const sev = c.severity ?? 0.5, bx = G.logX(10000, 10, 300);
      const P = G.spectrumPath(G.SPECTRA.dull(sev, 0), 10, 300, 160, 150), F = G.spectrumPath(G.SPECTRA.dull(sev, a), 10, 300, 160, 150);
      const before = share(m.airDb), aft = after.dull(m, a);
      return {
        shared: rect(10, 160, 300, 2, ink) + ticks([[100, '100'], [1000, '1k'], [5000, '5k'], [10000, '10k']]),
        problem: rect(bx, 10, 310 - bx, 150, 'rgb(242 84 45 / .12)') + path(P.area, 'var(--iw-cel-shade)') + text(bx + 6, 14, 'air', 'var(--iw-sting-shade)') + text(120, 14, `${pct(before)} of the energy`, 'var(--iw-sting-shade)'),
        fixed: rect(bx, 10, 310 - bx, 150, 'rgb(255 210 63 / .2)') + path(P.line, 'none', 'var(--iw-pencil)', 1.5) + path(F.area, 'var(--iw-paint)') + text(bx + 6, 14, 'air', ink) + text(120, 14, `${pct(before)} → ${pct(aft)}`, ink),
        hx: bx - 30, hy: 160 - 150 * G.SPECTRA.dull(sev, a)(12000) - 30, hy0: 160 - 150 * G.SPECTRA.dull(sev, 0)(12000) - 30,
        value: `+${Math.round(a * 9)} dB`,
        label: (t) => t ? `Dull: air above 10 kilohertz up from ${pct(before)} to ${pct(aft)}` : `Dull: only ${pct(before)} of the energy above 10 kilohertz`,
      };
    },
    thin(c, m, A, a) {
      const sev = Math.max(c.severity ?? 0, 0.6), bw = G.logX(250, 10, 300) - 10;
      const P = G.spectrumPath(G.SPECTRA.thin(sev, 0), 10, 300, 160, 150), F = G.spectrumPath(G.SPECTRA.thin(sev, a), 10, 300, 160, 150);
      return {
        shared: rect(10, 160, 300, 2, ink) + ticks([[100, '100'], [250, '250'], [1000, '1k'], [5000, '5k']]),
        problem: rect(10, 10, bw, 150, 'rgb(242 84 45 / .12)') + path(P.area, 'var(--iw-cel-shade)') + text(16, 14, 'chest', 'var(--iw-sting-shade)'),
        fixed: rect(10, 10, bw, 150, 'rgb(255 210 63 / .2)') + path(P.line, 'none', 'var(--iw-pencil)', 1.5) + path(F.area, 'var(--iw-paint)') + text(16, 14, 'chest', ink),
        hx: G.logX(120, 10, 300) + 20, hy: 160 - 150 * G.SPECTRA.thin(sev, a)(120) - 30, hy0: 160 - 150 * G.SPECTRA.thin(sev, 0)(120) - 30,
        value: `+${Math.round(a * 8.6)} dB`,
        label: (t) => t ? `Thin: chest lifted by ${Math.round(a * 8.6)} decibels` : 'Thin: not enough chest below 250 hertz',
      };
    },
    dry(c, m, A, a) {
      const ph = phrase(A), last = ph[ph.length - 1] || 0.3, tail = Array.from({ length: 24 }, (_, i) => Math.max(0.012, last * Math.exp((-i / 23) * (1.6 / Math.max(0.15, a)))));
      const body = env(ph.map((v) => Math.max(v, 0.012)), 10, 100, 168.5, 60), tw = 30 + Math.min(1, a / 0.35) * 115;
      const dec = m.decaySeconds ?? 0.3;
      return {
        shared: rect(10, 160, 300, 2, 'rgb(20 19 18 / .25)') + text(262, 170, 'a guess'),
        problem: body.replace('__F__', 'var(--iw-cel-shade)') + path('M178.5 40l0 100', 'none', 'var(--iw-sting)', 2.5) + path('M186.5 58l10-6m-9 38l12 0m-13 32l10 6', 'none', 'var(--iw-sting)') + text(10, 170, `phrase stops dead · ${dec.toFixed(1)} s`, 'var(--iw-sting-shade)'),
        fixed: `<g transform="translate(160 ${100 - 60 / 0.44 / 2})">${path(G.envelope(tail, tw, 60 / 0.44), 'rgb(255 210 63 / .5)', ink, 1.5)}</g>` + body.replace('__F__', 'var(--iw-paint)') + text(10, 170, `phrase ends · ${after.dry(m, a).toFixed(1)} s tail`, ink),
        hx: 190 + a * 46 + 22, hy: 74 - a * 57, hy0: 74,
        value: `room ${Math.round(a * 100) + 3}%`,
        label: (t) => t ? `Possibly too dry: a ${after.dry(m, a).toFixed(1)} second tail after each phrase` : 'Possibly too dry: phrases stop dead',
      };
    },
    loud(c, m, A, a) {
      const peak = Math.max(...A, 1e-3), norm = A.map((v) => Math.max(0.012, v / peak));
      const half = (lv) => 78 * (1 - (-1 - lv) / 60), aft = after.loud(m, a);
      const P = env(norm, 10, 100, 300, half(m.loudDb)), F = env(norm, 10, 100, 300, half(aft));
      return {
        shared: path('M10 22l300 0', 'none', ink, 1.5, '6 4') + text(10, 6, '−1 dBFS ceiling'),
        problem: P.replace('__F__', 'var(--iw-cel-shade)') + text(10, 170, `loud parts sit at ${db(m.loudDb)} dBFS`),
        fixed: P.replace('__F__', 'none').replace(/stroke="var\(--iw-ink\)" stroke-width="2"/, 'stroke="var(--iw-pencil)" stroke-width="1.5"') + F.replace('__F__', 'var(--iw-paint)') + text(10, 170, `loud parts ${db(m.loudDb)} → ${db(aft)} dBFS`, ink),
        hx: 258, hy: 60 - Math.min(1, a / 0.4) * 30, hy0: 60,
        value: `+${Math.round(aft - m.loudDb)} dB`,
        label: (t) => t ? `Demo loudness: pushed from ${db(m.loudDb)} to ${db(aft)} dBFS` : `Demo loudness: loud parts at ${db(m.loudDb)} dBFS`,
      };
    },
  };

  const CSS = `.drawing svg .dr-problem,.drawing svg .dr-fixed{transition:opacity var(--iw-dur-slow) var(--iw-ease-settle)}
.drawing svg[data-treated="true"] .dr-problem,.drawing svg[data-treated="false"] .dr-fixed{opacity:0}`;
  const GRIP = '<svg viewBox="0 0 11 11" aria-hidden="true"><path d="M3 1.5v8M1 3.5l2-2 2 2M8 9.5v-8M6 7.5l2 2 2-2"/></svg>';

  function render(container, o) {
    if (!document.getElementById('inkwell-drawings-css')) {
      const s = document.createElement('style'); s.id = 'inkwell-drawings-css'; s.textContent = CSS; document.head.appendChild(s);
    }
    const A = amps(o.overview);
    const d = B[o.id](o.card || {}, o.m || {}, A.length ? A : [0.3, 0.3], o.amount ?? (o.card && o.card.amount) ?? 0.5, o.compare);
    const treated = !!o.treated && !o.compare;
    let svg = container.querySelector('svg.dr');
    if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'dr'); svg.setAttribute('viewBox', '0 0 320 200'); svg.setAttribute('role', 'img'); container.prepend(svg); }
    svg.innerHTML = d.shared + `<g class="dr-problem">${d.problem}</g><g class="dr-fixed">${d.fixed}</g>`;
    svg.setAttribute('data-treated', String(treated));
    svg.setAttribute('aria-label', d.label(treated));
    container.toggleAttribute('data-reference', !!o.reference);

    let h = container.querySelector('.handle');
    if (!o.handle || o.reference) { h?.remove(); return { handleEl: null, axis: AXIS[o.id][0], dir: AXIS[o.id][1], label: d.label(treated) }; }
    if (!h) { h = document.createElement('div'); h.className = 'handle'; h.setAttribute('role', 'slider'); h.tabIndex = 0; h.innerHTML = GRIP + '<span class="mono"></span>'; container.appendChild(h); }
    const p = Math.round((o.amount ?? 0) * 100);
    h.querySelector('span').textContent = o.compare ? (d.value0 || VERB[o.id]) : treated ? d.value : VERB[o.id];
    h.setAttribute('aria-label', `${(o.card && o.card.title) || o.id} amount`);
    h.setAttribute('aria-valuemin', '0'); h.setAttribute('aria-valuemax', '100');
    h.setAttribute('aria-valuenow', String(p)); h.setAttribute('aria-valuetext', `${p}%`);
    const hy = treated ? d.hy : d.hy0;
    h.style.setProperty('--hx', `${(d.hx * S - h.offsetWidth / 2).toFixed(1)}px`);
    h.style.setProperty('--hy', `${(hy * S).toFixed(1)}px`);
    return { handleEl: h, axis: AXIS[o.id][0], dir: AXIS[o.id][1], label: d.label(treated) };
  }

  function hint(id, treated, compare) {
    if (compare) return 'You’re hearing it as recorded. Let go of C to snap back.';
    if (treated) return 'Drag the line to set how hard. Blue is how it was.';
    return id === 'noise' ? 'Switch it on, then drag the line to set the gate.' : 'Switch it on, then drag the line to set how hard.';
  }

  window.InkwellDrawings = { render, hint, verb: (id) => VERB[id], after, sibMax, share, pct, db, minus, words: (ov) => words(amps(ov)) };
})();
