// Vocal Doctor: listens to the dropped file itself, in the page. No engine and no DOM, so the
// same code runs in LUNA, on the wasm engine and in tests (fed generated signals).
//
// It measures; it does not judge. logic.js turns these numbers into symptoms.

const FRAME = 2048;
const HOP = 1024;

// Frequency bands in Hz. Ratios are of each frame's total energy above 60 Hz.
const BANDS = {
  rumble: [20, 80],
  body: [100, 250],
  mud: [200, 500],
  presence: [2000, 5000],
  sibilance: [5000, 9000],
  air: [10000, 16000],
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const db = (x) => (x > 1e-12 ? 10 * Math.log10(x) : -120);
const ampDb = (x) => (x > 1e-6 ? 20 * Math.log10(x) : -120);

function percentile(values, p) {
  if (!values.length) return -120;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/** Mix a decoded file's channels down to one Float32Array. */
function mono(channels) {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

/** Per-frame level (dB) and band energy ratios. */
function frames(samples, sampleRate) {
  const window = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
  const binHz = sampleRate / FRAME;
  const bandBins = Object.fromEntries(
    Object.entries(BANDS).map(([k, [lo, hi]]) => [k, [Math.ceil(lo / binHz), Math.min(FRAME / 2, Math.floor(hi / binHz))]]),
  );
  const floorBin = Math.ceil(60 / binHz);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const out = [];
  for (let start = 0; start + FRAME <= samples.length; start += HOP) {
    let sq = 0;
    let peak = 0;
    for (let i = 0; i < FRAME; i++) {
      const s = samples[start + i];
      sq += s * s;
      if (Math.abs(s) > peak) peak = Math.abs(s);
      re[i] = s * window[i];
      im[i] = 0;
    }
    fft(re, im);
    const power = new Float64Array(FRAME / 2);
    let total = 0;
    let all = 0;
    for (let k = 0; k < FRAME / 2; k++) {
      power[k] = re[k] * re[k] + im[k] * im[k];
      all += power[k];
      if (k >= floorBin) total += power[k];
    }
    const ratio = {};
    for (const [name, [lo, hi]] of Object.entries(bandBins)) {
      let e = 0;
      for (let k = lo; k <= hi; k++) e += power[k];
      ratio[name] = e / ((name === 'rumble' ? all : total) || 1);
    }
    out.push({ time: start / sampleRate, levelDb: ampDb(Math.sqrt(sq / FRAME)), peak, ratio });
  }
  return out;
}

/**
 * Runs of frames where `test` holds, merged when closer than `gapFrames`, as
 * `{ start, end, peak }` in seconds (peak: the value of `score` at its highest).
 */
function events(list, test, score, frameSeconds, gapFrames = 2) {
  const out = [];
  let cur;
  let quiet = 0;
  for (const f of list) {
    if (test(f)) {
      if (!cur) cur = { start: f.time, end: f.time, peak: score(f) };
      cur.end = f.time + frameSeconds;
      cur.peak = Math.max(cur.peak, score(f));
      quiet = 0;
    } else if (cur && ++quiet > gapFrames) {
      out.push(cur);
      cur = undefined;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Measure a vocal. `channels` is an array of Float32Arrays (an AudioBuffer's channels).
 * Returns plain numbers; every level is dBFS, every ratio is in dB relative to the frame total.
 */
function analyse(channels, sampleRate) {
  const samples = mono(channels);
  const list = frames(samples, sampleRate);
  const duration = samples.length / sampleRate;
  if (!list.length) return { duration, frames: 0, voiced: 0 };

  const levels = list.map((f) => f.levelDb);
  const loud = percentile(levels, 0.95);
  // Voiced: within 25 dB of the loud passages. Gaps: more than 30 dB down.
  const voiced = list.filter((f) => f.levelDb > loud - 25);
  const gaps = list.filter((f) => f.levelDb < loud - 30);
  const voicedLevels = voiced.map((f) => f.levelDb);
  const bandDb = (name, set = voiced) => db(mean(set.map((f) => f.ratio[name])));

  // Sibilance: voiced frames whose 5-9 kHz share jumps well above the vocal's own median.
  const sibMedian = percentile(voiced.map((f) => f.ratio.sibilance), 0.5);
  const sibilant = events(
    voiced,
    (f) => f.ratio.sibilance > Math.max(0.25, sibMedian * 4) && f.levelDb > loud - 18,
    (f) => db(f.ratio.sibilance),
    FRAME / sampleRate,
  );
  const notSibilant = voiced.filter((f) => f.ratio.sibilance <= Math.max(0.25, sibMedian * 4));

  // Decay: at each phrase end (voiced -> gap), how long until 20 dB down. Short tails = dry.
  const tails = [];
  for (let i = 1; i < list.length; i++) {
    if (list[i - 1].levelDb > loud - 12 && list[i].levelDb < list[i - 1].levelDb) {
      const from = list[i - 1].levelDb;
      let j = i;
      while (j < list.length && list[j].levelDb > from - 20 && j - i < 200) j++;
      if (j < list.length && list[j].levelDb <= from - 20) {
        const next = list.slice(j, j + 4);
        if (next.every((f) => f.levelDb < from - 20)) tails.push(((j - i + 1) * HOP) / sampleRate);
      }
    }
  }

  let peak = 0;
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > peak) peak = Math.abs(samples[i]);

  return {
    duration,
    frames: list.length,
    voiced: voiced.length,
    peakDb: ampDb(peak),
    loudDb: loud,
    noiseFloorDb: gaps.length >= 4 ? percentile(gaps.map((f) => f.levelDb), 0.5) : undefined,
    gapSeconds: (gaps.length * HOP) / sampleRate,
    levelSpreadDb: percentile(voicedLevels, 0.95) - percentile(voicedLevels, 0.2),
    rumbleDb: bandDb('rumble', gaps.length >= 4 ? gaps : voiced),
    bodyDb: bandDb('body'),
    mudDb: bandDb('mud'),
    presenceDb: bandDb('presence'),
    airDb: bandDb('air', notSibilant),
    sibilantMoments: sibilant.map((e) => ({ start: e.start, end: e.end, db: e.peak })),
    decaySeconds: tails.length >= 3 ? percentile(tails, 0.5) : undefined,
  };
}

/** Min/max per column for drawing the overview, from the mono mix. */
function overview(channels, columns) {
  const samples = mono(channels);
  const per = Math.max(1, Math.floor(samples.length / columns));
  const out = [];
  for (let c = 0; c < columns; c++) {
    let lo = 0;
    let hi = 0;
    for (let i = c * per; i < Math.min(samples.length, (c + 1) * per); i++) {
      if (samples[i] < lo) lo = samples[i];
      if (samples[i] > hi) hi = samples[i];
    }
    out.push([lo, hi]);
  }
  return out;
}

const VocalAnalysis = { analyse, overview, BANDS, FRAME, HOP };
globalThis.VocalAnalysis = VocalAnalysis;
