// The analysis, fed generated signals: no engine, no LUNA. `npm test`.
import { describe, expect, it } from 'vitest';

await import('../analysis.js');
const { analyse } = globalThis.VocalAnalysis;

const SR = 44100;

/** A "phrase": a tone with harmonics at `f0`, `seconds` long, at `amp`. */
function tone(f0, seconds, amp, harmonics = [1, 0.5, 0.35, 0.25, 0.15, 0.1]) {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    harmonics.forEach((h, k) => (s += h * Math.sin((2 * Math.PI * f0 * (k + 1) * i) / SR)));
    out[i] = (amp * s) / 2.35;
  }
  return out;
}

/** Seeded white noise. */
function noise(seconds, amp, seed = 1) {
  const out = new Float32Array(Math.round(seconds * SR));
  let x = seed;
  for (let i = 0; i < out.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = amp * ((x / 0x7fffffff) * 2 - 1);
  }
  return out;
}

/** Dense partials between 5.2 and 8.8 kHz: a crude "S". */
function hiss(seconds, amp) {
  const out = new Float32Array(Math.round(seconds * SR));
  const partials = Array.from({ length: 40 }, (_, k) => [5200 + k * 90, (k * 2.399) % (2 * Math.PI)]);
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (const [f, ph] of partials) s += Math.sin((2 * Math.PI * f * i) / SR + ph);
    out[i] = (amp * s) / Math.sqrt(partials.length * 2);
  }
  return out;
}

const join = (...parts) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const add = (a, b) => a.map((x, i) => x + (b[i] ?? 0));
const silence = (s) => new Float32Array(Math.round(s * SR));

describe('analysis', () => {
  it('measures a clean, steady vocal as having a quiet floor and an even level', () => {
    const v = join(tone(220, 1.5, 0.5), silence(0.5), tone(247, 1.5, 0.5), silence(0.5), tone(196, 1.5, 0.5), silence(0.5), tone(220, 1.5, 0.5), silence(0.5));
    const m = analyse([v], SR);
    expect(m.duration).toBeCloseTo(8, 0);
    expect(m.peakDb).toBeGreaterThan(-12);
    expect(m.levelSpreadDb).toBeLessThan(6);
    expect(m.sibilantMoments).toHaveLength(0);
    expect(m.noiseFloorDb === undefined || m.noiseFloorDb < -90).toBe(true);
  });

  it('finds noise in the gaps', () => {
    const phrases = join(tone(220, 1.5, 0.5), silence(0.6), tone(247, 1.5, 0.5), silence(0.6), tone(196, 1.5, 0.5), silence(0.6));
    const m = analyse([add(phrases, noise(phrases.length / SR, 0.01))], SR);
    expect(m.noiseFloorDb).toBeGreaterThan(-50);
    expect(m.noiseFloorDb).toBeLessThan(-30);
  });

  it('counts sibilant moments and says when they happen', () => {
    const v = join(tone(220, 1, 0.5), hiss(0.12, 0.6), tone(220, 1, 0.5), hiss(0.12, 0.6), tone(220, 1, 0.5), hiss(0.12, 0.6), tone(220, 1, 0.5));
    const m = analyse([v], SR);
    expect(m.sibilantMoments.length).toBe(3);
    expect(m.sibilantMoments[0].start).toBeGreaterThan(0.9);
    expect(m.sibilantMoments[0].start).toBeLessThan(1.1);
  });

  it('sees a big level spread when phrases jump around', () => {
    const v = join(tone(220, 1.5, 0.6), tone(220, 1.5, 0.06), tone(220, 1.5, 0.6), tone(220, 1.5, 0.05));
    expect(analyse([v], SR).levelSpreadDb).toBeGreaterThan(15);
  });

  it('hears more low-mid in a muddy vocal than a bright one', () => {
    const muddy = analyse([tone(300, 3, 0.5, [1, 0.9, 0.2])], SR);
    const bright = analyse([tone(900, 3, 0.5, [0.3, 1, 0.8, 0.6])], SR);
    expect(muddy.mudDb).toBeGreaterThan(bright.mudDb + 6);
  });

  it('measures decay: a hard stop is shorter than a long fade', () => {
    const fade = (s) => {
      const t = tone(220, s, 0.5);
      for (let i = 0; i < t.length; i++) t[i] *= Math.exp(-i / (0.25 * SR));
      return t;
    };
    const dry = analyse([join(...Array.from({ length: 5 }, () => join(tone(220, 0.8, 0.5), silence(0.6))))], SR);
    const wet = analyse([join(...Array.from({ length: 5 }, () => join(tone(220, 0.8, 0.5), fade(1.2), silence(0.4))))], SR);
    expect(dry.decaySeconds).toBeDefined();
    expect(wet.decaySeconds).toBeGreaterThan(dry.decaySeconds);
  });

  it('mixes stereo to mono and copes with an empty file', () => {
    const v = tone(220, 2, 0.5);
    expect(analyse([v, v], SR).peakDb).toBeCloseTo(analyse([v], SR).peakDb, 1);
    expect(analyse([new Float32Array(100)], SR)).toMatchObject({ frames: 0, voiced: 0 });
  });
});
