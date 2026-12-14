/* Vocal Doctor · Inkwell geometry
   Classic script (no modules). Exposes window.InkwellGeometry.
   These are the exact functions the designs were drawn with. Feed them live data;
   never hard-code the SVG paths from /assets (those are references only). */
(function () {
  'use strict';

  // ── Smoothing: Catmull-Rom → cubic Bézier. pts = [[x,y],...] ──
  function smooth(pts) {
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)}`
         + ` ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)}`
         + ` ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  }

  // ── Waveform envelope. amps = per-column peak 0..1 (max(|min|,|max|) of overview pairs) ──
  // Returns a closed path (top edge left→right, bottom edge right→left) for <path d>.
  // Design: viewBox 0 0 W H, centre H/2, amplitude A = H*0.44, min amplitude 0.012 so silence is a 2px ink line.
  function envelope(amps, W, H) {
    const cy = H / 2, A = H * 0.44, n = amps.length, dx = W / (n - 1);
    const top = amps.map((a, i) => [i * dx, cy - A * Math.max(0.012, a)]);
    const bot = amps.map((a, i) => [i * dx, cy + A * Math.max(0.012, a)]).reverse();
    return smooth(top) + ` L${bot[0][0].toFixed(1)} ${bot[0][1].toFixed(1)}` + smooth(bot).replace(/^M[^C]*/, '') + ' Z';
  }
  function ampsFromOverview(pairs) { return pairs.map(([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi))); }

  // ── What each treatment does to the overview (drawing only; the audio is the engine's job) ──
  // Applied in chain order, each scaled by its amount (0..1). Amount 0.85 reproduces the design.
  const TREAT = {
    noise:     (a, amt) => (a <= 0.02 ? a * (1 - amt) + 0.004 * amt : a),                 // gaps go silent
    sibilance: (a, amt, i, sib) => (sib[i] ? a - (a - 0.46) * Math.min(1, amt / 0.85) : a), // S peaks shaved to ~−7 dB
    uneven:    (a, amt) => { if (a < 0.02) return a; const t = a < 0.2 ? Math.min(0.42, a * 2.4) : (a < 0.7 ? 0.24 + (a - 0.2) * 0.45 : a); return a + (t - a) * Math.min(1, amt / 0.63); },
    loud:      (a, amt) => Math.min(0.8, a * (1 + 0.45 * Math.min(1, amt / 0.4))),
  };
  // sibMask[i] = true when column i falls inside a sibilance marker (±0.06 s)
  function sibMask(n, duration, markers) {
    return Array.from({ length: n }, (_, i) => { const t = (i / (n - 1)) * duration; return markers.some((m) => t >= m.start - 0.06 && t <= m.end + 0.06); });
  }
  function treatedAmps(amps, active /* {id: amount} */, duration, markers) {
    const sib = sibMask(amps.length, duration, markers || []);
    return amps.map((a, i) => {
      let v = a;
      for (const id of ['noise', 'sibilance', 'uneven', 'loud']) if (active[id] != null) v = TREAT[id](v, active[id], i, sib);
      return v;
    });
  }

  // ── Spectrum drawings (mud, dull, thin). Log axis 50 Hz–16 kHz over plot width ──
  const F0 = 50, F1 = 16000;
  const lx = (f, x0, w) => x0 + w * (Math.log10(f) - Math.log10(F0)) / (Math.log10(F1) - Math.log10(F0));
  const g = (f, c, w, h) => h * Math.exp(-Math.pow((Math.log10(f) - Math.log10(c)) / w, 2));
  const base = (f) => 0.42 + g(f, 250, 0.45, 0.18) - Math.max(0, Math.log10(f / 2500)) * 0.25;
  // severity s 0..1 and amount a 0..1 → curve. a = 0 is the problem, a = default amount is "fixed".
  const SPECTRA = {
    mud:  (s, a) => (f) => 0.3 + g(f, 120, 0.5, 0.1) - Math.max(0, Math.log10(f / 3000)) * 0.3 + g(f, 320, 0.22, 0.12 + 0.36 * s * (1 - a)),
    dull: (s, a) => (f) => base(f) - Math.max(0, Math.log10(f / 4000)) * 1.1 * (1 - 0.55 * a) + g(f, 11000, 0.3, 0.1 * a),
    thin: (s, a) => (f) => base(f) - Math.max(0, Math.log10(220 / f)) * 0.9 * s * (1 - a) + g(f, 140, 0.25, 0.12 * a),
  };
  function spectrumPath(fn, x0, w, baseline, height) {
    const pts = [];
    for (let i = 0; i <= 60; i++) { const f = Math.pow(10, Math.log10(F0) + (i / 60) * (Math.log10(F1) - Math.log10(F0))); pts.push([lx(f, x0, w), baseline - height * Math.max(0.01, fn(f))]); }
    return { line: smooth(pts), area: smooth(pts) + ` L${pts[pts.length - 1][0]} ${baseline} L${pts[0][0]} ${baseline} Z` };
  }

  // ── Sibilance drawing: one spike per marker; fixed spikes are cut at the ceiling ──
  function spikePath(x, baseline, top, ceiling) {
    if (ceiling == null || ceiling <= top) return `M${x - 16} ${baseline} Q${x - 4} ${baseline - 40} ${x} ${top} Q${x + 4} ${baseline - 40} ${x + 16} ${baseline} Z`;
    return `M${x - 16} ${baseline} Q${x - 8} ${baseline - 42} ${x - 6} ${ceiling} L${x + 6} ${ceiling} Q${x + 8} ${baseline - 42} ${x + 16} ${baseline} Z`;
  }
  // de-esser reduction in dB for an amount (design: 0.85 → 7 dB)
  const deEssDb = (amount) => +(amount * 8.25).toFixed(1);

  // ── Uneven drawing: word levels in dB → evened levels ──
  const evenWord = (d, amount) => { const t = d < -12 ? d * 0.45 - 5.5 : d * 0.8 - 3; return d + (t - d) * Math.min(1, amount / 0.63); };

  // ── Health score ──
  // score = 100 − Σ severity·14·untreated ; untreated = 1 when off, (1 − amount) when on.
  // Problem vocal: diagnosis 51 · noise+S on 75 · +mud 82 · all five on 89. Clean vocal 100.
  function health(cards, active /* {id: amount} */) {
    let loss = 0;
    for (const c of cards) { if (!c.found || c.id === 'loud') continue; const u = active[c.id] != null ? 1 - active[c.id] : 1; loss += c.severity * 14 * u; }
    return Math.max(0, Math.min(100, Math.round(100 - loss)));
  }
  function healthStatus(v) { return v >= 90 ? 'Clean bill of health' : v >= 70 ? 'Getting there' : v >= 41 ? 'Rough edges' : 'Needs work'; }
  // Gauge: semicircle, 0 at left (180°) to 100 at right (0°). Needle element points DOWN at rest from the hub,
  // so CSS rotation (clockwise, deg) = 90 + 1.8·v  (0 → points left, 100 → points right).
  const needleDeg = (v) => 90 + 1.8 * v;

  // ── Springs (semi-implicit Euler). Use for switch knob, drag handle, needle. ──
  function spring({ stiffness, damping, mass = 1 }, from, to, onFrame, onDone) {
    let x = from, v = 0, last = performance.now(), raf;
    const step = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000); last = now;
      const a = (stiffness * (to - x) - damping * v) / mass; v += a * dt; x += v * dt;
      onFrame(x);
      if (Math.abs(to - x) < 0.001 && Math.abs(v) < 0.001) { onFrame(to); onDone && onDone(); return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }
  function readSpring(name) {
    const [s, d, m] = getComputedStyle(document.documentElement).getPropertyValue(`--iw-spring-${name}`).trim().split(/\s+/).map(Number);
    return { stiffness: s, damping: d, mass: m || 1 };
  }

  window.InkwellGeometry = { smooth, envelope, ampsFromOverview, treatedAmps, sibMask, SPECTRA, spectrumPath, logX: lx, spikePath, deEssDb, evenWord, health, healthStatus, needleDeg, spring, readSpring };
})();
