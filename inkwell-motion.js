// Vocal Doctor · Inkwell motion (§8). Animation only: no data, no engine. Only transform and
// opacity move. Durations, easings and springs come from tokens.css.
(function () {
  'use strict';
  const G = window.InkwellGeometry;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ms = (n) => parseFloat(css(n)) || 0;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const anim = (el, frames, dur, easing, extra = {}) => (el && el.animate ? el.animate(frames, { duration: reduced() ? 120 : dur, easing: reduced() ? 'linear' : easing, ...extra }) : null);
  const frames2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const stops = new WeakMap();

  // Switch on: wind-up, snap spring to 16px, squash for two frames. Off: ease out, no squash.
  async function switchOn(sw) {
    const k = sw.querySelector('.switch__knob');
    if (reduced()) return;
    stops.get(k)?.();
    k.style.transform = 'translateX(-3px)';
    await new Promise((r) => setTimeout(r, ms('--iw-dur-tick')));
    await new Promise((r) => stops.set(k, G.spring(G.readSpring('snap'), -3, 16, (x) => (k.style.transform = `translateX(${x}px)`), r)));
    k.style.transform = `translateX(16px) scale(${css('--iw-stretch')}, ${css('--iw-squash')})`;
    await frames2();
    k.style.transform = '';
  }
  function switchOff(sw) {
    const k = sw.querySelector('.switch__knob');
    stops.get(k)?.(); k.style.transform = '';
    anim(k, [{ transform: 'translateX(16px)' }, { transform: 'translateX(0)' }], ms('--iw-dur-base'), css('--iw-ease-exit'));
  }

  // Free limit: knob 40% of the way, shake ±3px ×3, shake lines flash, callout pops.
  function refuse(sw, lines) {
    const k = sw.querySelector('.switch__knob');
    anim(k, [{ transform: 'translateX(0)' }, { transform: 'translateX(6px)', offset: 0.33 }, { transform: 'translateX(3px)', offset: 0.44 }, { transform: 'translateX(9px)', offset: 0.55 },
      { transform: 'translateX(3px)', offset: 0.66 }, { transform: 'translateX(9px)', offset: 0.77 }, { transform: 'translateX(0)' }], 360, 'linear');
    if (lines) anim(lines, [{ opacity: 1 }, { opacity: 1, offset: 0.08 }, { opacity: 0, offset: 0.1 }, { opacity: 1, offset: 0.4 }, { opacity: 1, offset: 0.48 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.8 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], 400, 'linear');
  }

  // Health needle: needle spring; score counts at 24 fps.
  const needleState = new WeakMap();
  function needle(el, toScore, { instant } = {}) {
    const from = needleState.get(el) ?? toScore;
    needleState.set(el, toScore);
    stops.get(el)?.();
    if (instant || reduced() || from === toScore) { el.style.setProperty('--deg', `${G.needleDeg(toScore)}deg`); return; }
    stops.set(el, G.spring(G.readSpring('needle'), from, toScore, (v) => el.style.setProperty('--deg', `${G.needleDeg(v)}deg`)));
  }
  const counters = new WeakMap();
  function count(el, to, from) {
    clearInterval(counters.get(el));
    if (from == null || reduced() || from === to) { el.textContent = to; return; }
    let v = from; const step = to > from ? 1 : -1;
    counters.set(el, setInterval(() => { v += step; el.textContent = v; if (v === to) clearInterval(counters.get(el)); }, 1000 / 24));
  }

  // Examination: the scan cover runs at the analysis pace (minimum 1.2 s). onTick(p) per frame.
  function scan(root, durMs, onTick) {
    const cover = root.querySelector('.scan__cover'), line = root.querySelector('.scan__line'), head = root.querySelector('.scan__head');
    const w = root.clientWidth, t0 = performance.now(), dur = Math.max(1200, durMs);
    return new Promise((resolve) => {
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        root.style.setProperty('--cover', String(1 - p));
        head.style.setProperty('--sx', `${p * w}px`);
        onTick?.(p);
        if (p < 1) requestAnimationFrame(step); else resolve();
      };
      if (reduced()) { onTick?.(1); root.style.setProperty('--cover', '0'); resolve(); } else requestAnimationFrame(step);
    });
  }
  const pop = (el) => anim(el, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], ms('--iw-dur-quick'), css('--iw-ease-pop'));
  // Rows dealt worst first.
  function deal(els) {
    els.forEach((el, i) => anim(el, [{ transform: 'translateY(-12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], ms('--iw-dur-slow') || 420, css('--iw-ease-settle'), { delay: i * (ms('--iw-stagger') || 0), fill: 'backwards' }));
  }
  const fadeIn = (el, dur = ms('--iw-dur-quick')) => anim(el, [{ opacity: 0 }, { opacity: 1 }], dur, css('--iw-ease-settle'));
  const inkSlot = (el) => anim(el, [{ opacity: 0.6 }, { opacity: 1 }], 240, css('--iw-ease-settle'));

  // Compare press / release on the button.
  const press = (el) => anim(el, [{ transform: 'translateY(0)' }, { transform: 'translateY(2px)' }], ms('--iw-dur-tick'), css('--iw-ease-settle'));
  const release = (el) => anim(el, [{ transform: 'translateY(-1px)' }, { transform: 'translateY(0)' }], ms('--iw-dur-quick'), css('--iw-ease-pop'));

  // Stamps land (Pro stamp, ALL CLEAR).
  function stamp(el, fromRot, toRot, scale = 1.3, squash) {
    const a = anim(el, [{ transform: `scale(${scale}) rotate(${fromRot}deg)`, opacity: 0 }, { transform: `scale(1) rotate(${toRot}deg)`, opacity: 1 }], ms('--iw-dur-base'), css('--iw-ease-pop'));
    if (squash && a && !reduced()) a.onfinish = () => anim(el, [{ transform: `rotate(${toRot}deg) scale(${css('--iw-stretch')}, ${css('--iw-squash')})` }, { transform: `rotate(${toRot}deg)` }], 34, 'linear');
  }
  // Clean bill: fine-row ticks 70 ms apart.
  const ticksIn = (els) => els.forEach((el, i) => anim(el, [{ opacity: 0 }, { opacity: 1 }], 160, css('--iw-ease-settle'), { delay: i * 70, fill: 'backwards' }));

  // Pro unlock: every pencil element in view inks left to right, staggered by x.
  function inkSweep(els) {
    const dur = ms('--iw-dur-ink') || 700;
    const xs = els.map((e) => e.getBoundingClientRect().left), x0 = Math.min(...xs), x1 = Math.max(...xs) || 1;
    return Promise.all(els.map((el, i) => {
      const r = el.getBoundingClientRect(); if (!r.width) return null;
      const c = el.cloneNode(true); c.removeAttribute('id'); c.setAttribute('aria-hidden', 'true');
      Object.assign(c.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: 0, zIndex: 40,
        background: 'var(--iw-cel)', color: 'var(--iw-ink)', borderColor: 'var(--iw-ink)', borderStyle: 'solid', pointerEvents: 'none' });
      document.body.appendChild(c);
      const a = anim(c, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)', offset: 0.85 }, { clipPath: 'inset(0 0 0 0)', opacity: 0 }], dur, css('--iw-ease-settle'), { delay: reduced() ? 0 : ((xs[i] - x0) / (x1 - x0 || 1)) * 240 });
      return (a ? a.finished : Promise.resolve()).catch(() => {}).then(() => c.remove());
    }));
  }

  // Error: the sheet shakes once, the flatline halves part.
  function shake(el) { anim(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], ms('--iw-dur-base'), css('--iw-ease-exit')); }

  // Toast: drops in, leaves on opacity.
  let toastTimer;
  function toast(el, on) {
    clearTimeout(toastTimer);
    if (on) { el.setAttribute('data-on', ''); toastTimer = setTimeout(() => el.removeAttribute('data-on'), 2600); } else el.removeAttribute('data-on');
  }
  // Focus swaps: 160 ms cross-fade, no travel.
  const crossfade = (el) => fadeIn(el, 160);
  // Sting mark pulse when the playhead crosses it.
  function pulse(mark) { mark.setAttribute('data-pulse', ''); setTimeout(() => mark.removeAttribute('data-pulse'), 160); }

  window.InkwellMotion = { switchOn, switchOff, refuse, needle, count, scan, pop, deal, fadeIn, inkSlot, press, release, stamp, ticksIn, inkSweep, shake, toast, crossfade, pulse, reduced };
})();
