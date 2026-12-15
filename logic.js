// Vocal Doctor: logic that does not touch the DOM, so tests can exercise it against Luna.MockEngine.
//
// Three parts:
//   1. diagnose(): analysis.js measurements -> symptoms, worst first.
//   2. The treatment chain: one plug-in per symptom, inserted once in a fixed order and
//      switched IN/OUT, with settings matched to plug-in parameters by name.
//   3. The plan: what Free and Pro show. Pro is Spark: the same treatments through Spark
//      plug-ins, for users LUNA reports as licensed. Everyone else gets the Spark offer.

// The 9 plug-ins the wasm engine carries, in chain order. Luna Channel is the track's own
// strip (its fader does the level matching), so it is not inserted. `ids` are tried first,
// then a name search of the catalog.
const CHAIN = [
  { key: 'gate', name: 'Gate', ids: ['uaudio_gate'] },
  { key: 'eq', name: 'LUNA Channel EQ', ids: ['uaudio_qi_eq'] },
  { key: 'comp', name: 'Precision EQ/Compressor 2', search: 'Precision EQ', ids: ['uaudio_precision_eq_compressor_2'] },
  { key: 'deess', name: 'Precision De-Esser 2', search: 'De-Esser', ids: ['uaudio_precision_deesser_2'] },
  { key: 'hz', name: 'Precision Enhancer Hz 2', search: 'Enhancer Hz', ids: ['uaudio_precision_enhancer_hz_2'] },
  { key: 'khz', name: 'Precision Enhancer kHz 2', search: 'Enhancer kHz', ids: ['uaudio_precision_enhancer_khz_2'] },
  { key: 'verb', name: 'LUNA Channel Reverb', ids: ['uaudio_qi_reverb'] },
  { key: 'max', name: 'Precision Maximizer 2', search: 'Maximizer', ids: ['uaudio_precision_maximizer_2'] },
];

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const lerp = (a, b, t) => a + (b - a) * t;
const seconds = (s) => (s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

// Each treatment: the symptom it answers (severity 0..1 from the measurements, 0 = healthy),
// the evidence shown on its card, and its settings at `amount` 0..1.
// Parameter names are the real ones the wasm engine reports (engine 1_0_0_13, read with
// `?debug=1`). A setting writes `real` (plug-in units)
// when given, else `normalized` (0..1).
const TREATMENTS = [
  {
    id: 'noise',
    plugin: 'gate',
    title: 'Background noise',
    fix: 'Gate',
    blurb: 'Hiss, hum or room noise in the gaps between phrases.',
    severity: (m) => (m.noiseFloorDb === undefined ? 0 : clamp((m.noiseFloorDb - (m.loudDb - 60)) / 20)),
    evidence: (m) => `Gaps sit at ${Math.round(m.noiseFloorDb)} dBFS, ${Math.round(m.loudDb - m.noiseFloorDb)} dB under the vocal.`,
    settings: (m, a) => [
      // UA Gate reports Threshold and Reject as bare 0..1 values: normalized only.
      { match: /^threshold$/i, normalized: lerp(0.78, 0.88, a) }, // measured: below ~0.7 does nothing, 0.95 eats quiet words
      { match: /^reject$/i, normalized: 1 },
    ],
  },
  {
    id: 'mud',
    plugin: 'eq',
    title: 'Muddy or boomy',
    fix: 'LUNA Channel EQ',
    blurb: 'Too much low-mid and rumble, so the words blur.',
    severity: (m) => clamp(Math.max((m.mudDb + 7) / 6, (m.rumbleDb + 25) / 15)),
    evidence: (m) => `200-500 Hz carries ${Math.round(100 * 10 ** (m.mudDb / 10))}% of the energy; rumble at ${Math.round(m.rumbleDb)} dB.`,
    settings: (m, a) => [
      // LUNA Channel EQ: band 1 becomes a low cut, band 3 (off by default) a bell cut at 320 Hz.
      { match: /^band 1 type$/i, step: 'Low Cut' },
      { match: /^band 1 frequency$/i, real: lerp(70, 120, a) },
      { match: /^band 3 on$/i, step: 'On' },
      { match: /^band 3 frequency$/i, real: 320 },
      { match: /^band 3 gain$/i, real: -lerp(3, 9, a) },
    ],
  },
  {
    id: 'uneven',
    plugin: 'comp',
    title: 'Uneven level',
    fix: 'Precision EQ/Compressor 2',
    blurb: 'Some words jump out, others disappear.',
    severity: (m) => clamp((m.levelSpreadDb - 10) / 12),
    evidence: (m) => `Loud and quiet words are ${Math.round(m.levelSpreadDb)} dB apart.`,
    settings: (m, a) => [
      { match: /^autogain$/i, step: 'Off' }, // auto-gain lifts the noise between phrases
      { match: /thresh/i, real: m.loudDb - lerp(6, 14, a), normalized: lerp(0.55, 0.3, a) },
      { match: /ratio/i, real: lerp(3, 4.5, a), normalized: lerp(0.35, 0.5, a) },
      { match: /^dyn lvl$/i, normalized: 0.5 + lerp(9, 13.5, a) / 31 }, // make-up matched to the measured loss: 0.5 = 0 dB, ~31 dB per unit
    ],
  },
  {
    id: 'sibilance',
    plugin: 'deess',
    title: "Harsh S's",
    fix: 'Precision De-Esser 2',
    blurb: "S, T and SH sounds that spit and sting.",
    severity: (m) => clamp((m.sibilantMoments?.length ?? 0) / Math.max(4, m.duration / 4)),
    evidence: (m) => `${m.sibilantMoments.length} harsh moment${m.sibilantMoments.length === 1 ? '' : 's'}, first at ${seconds(m.sibilantMoments[0]?.start ?? 0)}.`,
    markers: (m) => m.sibilantMoments ?? [],
    settings: (m, a) => [
      { match: /^thresh/i, real: -lerp(25, 45, a), normalized: lerp(0.45, 0.15, a) },
    ],
  },
  {
    id: 'thin',
    plugin: 'hz',
    title: 'Thin',
    fix: 'Precision Enhancer Hz 2',
    blurb: 'Not enough chest and weight.',
    severity: (m) => clamp((-m.bodyDb - 12) / 10),
    evidence: (m) => `100-250 Hz is only ${(100 * 10 ** (m.bodyDb / 10)).toFixed(1)}% of the energy.`,
    settings: (m, a) => [{ match: /^effect$/i, normalized: lerp(0.35, 0.9, a) }],
  },
  {
    id: 'dull',
    plugin: 'khz',
    title: 'Dull',
    fix: 'Precision Enhancer kHz 2',
    blurb: 'Lacks air and detail at the top.',
    severity: (m) => clamp((-m.airDb - 22) / 12),
    evidence: (m) => `Above 10 kHz there's ${(100 * 10 ** (m.airDb / 10)).toFixed(2)}% of the energy (S's left out).`,
    settings: (m, a) => [{ match: /^mode$/i, step: 'B Vocal' }, { match: /^(sensitivity|effect)$/i, normalized: lerp(0.15, 0.4, a) }], // 0.85 was +15 dB of scratch
  },
  {
    id: 'dry',
    plugin: 'verb',
    title: 'Possibly too dry',
    fix: 'LUNA Channel Reverb',
    blurb: 'Phrases stop dead. A guess, from how fast they fade.',
    severity: (m) => (m.decaySeconds === undefined ? 0 : clamp((0.25 - m.decaySeconds) / 0.18) * 0.7),
    evidence: (m) => `Phrases fade 20 dB in about ${Math.round(m.decaySeconds * 1000)} ms.`,
    settings: (m, a) => [
      { match: /^mix$/i, normalized: lerp(0.15, 0.35, a) },
      { match: /^decay$/i, real: lerp(0.6, 1.6, a), normalized: lerp(0.15, 0.35, a) },
    ],
  },
  {
    id: 'loud',
    plugin: 'max',
    title: 'Demo loudness',
    fix: 'Precision Maximizer 2',
    blurb: 'Push it up to release level for a quick demo.',
    pro: true,
    severity: (m) => clamp((-10 - m.loudDb) / 14) * 0.5,
    evidence: (m) => `The loud parts sit at ${Math.round(m.loudDb)} dBFS.`,
    settings: (m, a) => [
      { match: /^input$/i, real: lerp(2, 12, a) },
      { match: /^output$/i, real: -1 },
    ],
  },
];

/** Severity above this shows as a symptom; below, the treatment is listed as healthy. */
const SHOW_AT = 0.15;

const FREE_LIMIT = 3;

/** What each plan offers. Pro is Spark: the same treatments through Spark plug-ins. */
const PLANS = {
  free: { name: 'Free', treatments: FREE_LIMIT, fineTune: false, prescriptions: false, export: false, loudness: false },
  pro: { name: 'Pro', treatments: Infinity, fineTune: true, prescriptions: true, export: true, loudness: true },
};

const VocalLogic = {
  CHAIN,
  TREATMENTS,
  PLANS,
  FREE_LIMIT,

  treatment(id) {
    return TREATMENTS.find((t) => t.id === id);
  },

  /**
   * Every treatment as a card, worst first: `{ id, title, fix, blurb, severity, level,
   * evidence, markers, pro, found }`. `found` is false for a healthy one.
   */
  diagnose(m) {
    if (!m || !m.voiced) return [];
    return TREATMENTS.map((t) => {
      const severity = Number.isFinite(t.severity(m)) ? t.severity(m) : 0;
      const found = severity >= SHOW_AT;
      return {
        id: t.id,
        title: t.title,
        fix: t.fix,
        blurb: t.blurb,
        pro: !!t.pro,
        severity,
        found,
        level: severity >= 0.66 ? 'severe' : severity >= 0.33 ? 'moderate' : found ? 'mild' : 'healthy',
        evidence: found ? t.evidence(m) : '',
        markers: found && t.markers ? t.markers(m) : [],
        amount: clamp(0.35 + severity * 0.5),
      };
    }).sort((a, b) => Number(b.found) - Number(a.found) || b.severity - a.severity);
  },

  /**
   * Whether a treatment can be switched on: `{ ok, reason }`. Free allows FREE_LIMIT at once
   * and no Pro-only treatment. `active` is the set of ids already on.
   */
  canTreat(id, active, plan) {
    const t = VocalLogic.treatment(id);
    if (!t) return { ok: false, reason: 'unknown' };
    if (active.has(id)) return { ok: true };
    if (t.pro && plan !== 'pro') return { ok: false, reason: 'pro' };
    if (active.size >= PLANS[plan].treatments) return { ok: false, reason: 'limit' };
    return { ok: true };
  },

  /** The parameter a setting writes: the first whose name matches. */
  findParam(params, match) {
    return params.find((p) => match.test(p.name.value ?? ''));
  },

  /** Write one treatment's settings to its slot. Returns `{ matched, missed }` setting counts. */
  async writeSettings(slot, treatmentId, measurements, amount, prefix = '', list) {
    const t = VocalLogic.treatment(treatmentId);
    let matched = 0;
    let missed = 0;
    const used = new Set();
    for (const s of list || t.settings(measurements, amount)) {
      const pool = slot.params.filter((x) => !used.has(x) && (x.name.value ?? '').startsWith(prefix));
      const p = pool.find((x) => s.match.test((x.name.value ?? '').slice(prefix.length)));
      if (!p) {
        missed++;
        continue;
      }
      used.add(p);
      matched++;
      if (s.step !== undefined) {
        // A list control (LUNA Channel EQ band type, on/off): pick the step by its label.
        const steps = p.displayValues?.value || [];
        const at = steps.indexOf(s.step);
        if (at >= 0) await p.normalized.set(steps.length > 1 ? at / (steps.length - 1) : 0);
        continue;
      }
      if (s.real !== undefined && !p.discrete.value) {
        try {
          await p.real.set(Luna.float(s.real));
          continue;
        } catch {
          // Out of range or not a number control: fall through to normalized.
        }
      }
      if (s.normalized !== undefined) await p.normalized.set(clamp(s.normalized));
    }
    return { matched, missed };
  },

  /** The catalog id for each chain entry the engine has, by key. Missing ones are left out. */
  async resolvePlugins(luna) {
    // Exact native ids only. A name search would also find the UAD hardware versions
    // ("UAD Precision De-Esser"), which LUNA refuses without UAD hardware.
    await luna.plugins.load();
    // The web engine answers load() before its catalog has arrived (engine 1_0_0_17 takes a
    // few seconds after boot), so wait for the chain's ids to show up there.
    const any = () => CHAIN.some((entry) => entry.ids.some((x) => luna.plugins.byId?.(x)));
    if (luna.engine === 'wasm' && !any()) {
      try { await Luna.settle(any, 'plugin catalog', { timeoutMs: 30_000, refresh: () => luna.plugins.load() }); } catch (e) { console.warn(e); }
    }
    const out = {};
    for (const entry of CHAIN) {
      const id = entry.ids.find((x) => luna.plugins.byId?.(x));
      if (id) out[entry.key] = id;
    }
    return out;
  },

  /**
   * Put the vocal on a new track: upload the File, make a track matching its channels, and
   * place the clip at the start. Resolves to the track.
   */
  async placeVocal(session, file, { stereo = false, durationSeconds, onProgress } = {}) {
    const source = await session.uploadFile({ bytes: file, onProgress });
    const [track] = await session.newTrack({ name: 'Vocal Doctor', stemFormat: stereo ? 'stereo' : 'mono', makeNameUnique: true });
    const timeline = session.musical.timeline;
    if (!timeline.tempoLoaded) await Luna.settle(() => timeline.tempoLoaded, 'tempo map', { timeoutMs: 10_000 });
    const seconds = durationSeconds ?? (source.length?.value ?? 0) / 1e9;
    const stopTick = Math.max(Luna.TICKS_PER_BEAT, Math.round(timeline.tickAtSeconds(seconds)));
    // SDK 3.1.3 needs the span of the file to play, in nanoseconds: the whole file.
    const sourceStopNs = source.length?.value || Math.round(seconds * 1e9);
    await session.insertClip({ trackUid: track.id, sourceUid: source.id, startTick: 0, stopTick, sourceStartNs: 0, sourceStopNs });
    return track;
  },

  /**
   * Insert the whole chain on `track` once, every slot bypassed, as one undo step. Resolves
   * to `{ slots: { key: Effect }, missing: [names] }`.
   */
  async buildChain(session, track, pluginIds, onProgress) {
    const present = CHAIN.filter((c) => pluginIds[c.key]);
    const missing = CHAIN.filter((c) => !pluginIds[c.key]).map((c) => c.name);
    // Progress: how many of the track's effect slots report a loaded plug-in, read from LUNA's
    // pushes while insertPlugins waits.
    let reported = -1;
    const report = () => {
      const n = Math.min(present.length, track.effectSlots.filter((e) => e.loaded.value).length);
      if (n !== reported) onProgress?.((reported = n), present.length);
    };
    const poll = onProgress ? setInterval(report, 50) : undefined;
    let effects;
    try {
      effects = await session.insertPlugins(
        present.map((c) => ({ channel: track, pluginId: pluginIds[c.key] })),
        { name: 'Vocal Doctor chain' },
      );
    } finally {
      clearInterval(poll);
    }
    onProgress?.(present.length, present.length);
    const slots = {};
    present.forEach((c, i) => (slots[c.key] = effects[i]));
    await Promise.all(effects.map((e) => e.controls.load()));
    await session.transaction('Vocal Doctor: start bypassed', async () => {
      for (const e of effects) await e.setIn(false);
    });
    return { slots, missing };
  },

  /** Switch a treatment on with its settings at `amount`, or off. One undo step. */
  async setTreatment(session, slots, treatmentId, measurements, on, amount) {
    if (slots.channel) return CHANNEL.set(session, slots.channel, treatmentId, measurements, on, amount);
    const t = VocalLogic.treatment(treatmentId);
    const slot = slots[t.plugin];
    if (!slot) return { matched: 0, missed: 0, unavailable: true };
    let result = { matched: 0, missed: 0 };
    const own = SPARK.SETTINGS[slot.pluginId?.value];
    await session.transaction(`${on ? 'Treat' : 'Untreat'}: ${t.title}`, async () => {
      if (on) result = await VocalLogic.writeSettings(slot, treatmentId, measurements, amount, '', own?.(measurements, amount));
      await slot.setIn(on);
    });
    return result;
  },

  /** Retune an active treatment while its slider moves: each step replaces the last. */
  async retune(session, slots, treatmentId, measurements, amount) {
    if (slots.channel) {
      const m = CHANNEL.MODULES[treatmentId];
      if (!m) return;
      return session.transaction('Vocal Doctor: amount', () => VocalLogic.writeSettings(slots.channel, treatmentId, measurements, amount, m.prefix), { continuous: true });
    }
    const slot = slots[VocalLogic.treatment(treatmentId).plugin];
    if (!slot) return;
    const own = SPARK.SETTINGS[slot.pluginId?.value];
    await session.transaction('Vocal Doctor: amount', () => VocalLogic.writeSettings(slot, treatmentId, measurements, amount, '', own?.(measurements, amount)), { continuous: true });
  },

  /** Hear the vocal untreated (`bypass` true) or treated, with the fader offsetting the level. */
  async compare(session, track, slots, activeIds, bypass, offsetDb) {
    const keys = slots.channel ? ['channel'] : [...activeIds].map((id) => VocalLogic.treatment(id).plugin).filter((k) => slots[k]);
    await session.transaction('Vocal Doctor: compare', async () => {
      for (const k of keys) await slots[k].setIn(!bypass);
      await track.gain.real.set(Luna.float(bypass ? offsetDb : 0));
    });
  },
};

/**
 * Learns how much louder the treatment is, from the track meter, so the untreated sound can be
 * played back at the same loudness. Feed it meter readings (0..1, LUNA's meter scale) while
 * playing; `offsetDb()` is what to add to the untreated sound.
 */
class LevelMatch {
  constructor() {
    this.sums = { treated: [0, 0], bypassed: [0, 0] };
  }

  /** `appliedDb`: the fader offset in place when `level` was read, taken back out. */
  feed(level, bypassed, appliedDb = 0) {
    if (!(level > 0.001)) return; // silence says nothing
    const s = this.sums[bypassed ? 'bypassed' : 'treated'];
    s[0] += 20 * Math.log10(level) - appliedDb;
    s[1]++;
  }

  /** 0 until both states have been heard for a while. Clamped to +-12 dB. */
  offsetDb() {
    const [t, tn] = this.sums.treated;
    const [b, bn] = this.sums.bypassed;
    if (tn < 15 || bn < 15) return 0;
    return clamp(t / tn - b / bn, -12, 12);
  }

  reset() {
    this.sums = { treated: [0, 0], bypassed: [0, 0] };
  }
}

VocalLogic.LevelMatch = LevelMatch;

// ───────── Spark (Pro) ─────────
// Pro runs the same treatments through Spark plug-ins. Each chain slot names the Spark
// plug-ins that suit it, best first, as catalog search terms; a slot with no installed match
// keeps its standard plug-in. Spark plug-ins exist only in LUNA on the desktop: the wasm
// engine carries the 9 standard ones, so on the web Pro is the offer alone.
const SPARK = {
  ADD_ON_ID: 'com.cp.vocal_doctor',
  /** The Store cart with paid monthly Spark in it (UAD-SPARK-MONTHLY), as the bounty test uses. */
  CART_URL: 'https://www.uaudio.com/cart?item=39735974068313',
  /**
   * The test partner's Impact link (https://universalaudio.pxf.io/Pz5YBq) lands on the Spark
   * product page. The same partner ids as a deep link (`u=`) land on the cart with Spark Monthly
   * in it and keep the attribution; offerLink adds subId1 = this Add On's id.
   */
  PARTNER_LINK: 'https://universalaudio.pxf.io/c/6580323/3133407/39245?u=' + encodeURIComponent('https://www.uaudio.com/cart?item=39735974068313'),
  // Native ids, best first, from LUNA 3.1.3's catalog. Desktop LUNA has none of the web
  // engine's standard plug-ins, so there Pro (Spark) is how Vocal Doctor treats at all.
  CHAIN: {
    gate: ['uaudio_ssl_e_channel_strip'],
    eq: ['uaudio_neve_1073', 'uaudio_pultec_eqp-1a'],
    comp: ['uaudio_teletronix_la-2a_silver', 'uaudio_teletronix_la-2a_gray', 'uaudio_ua_1176ln_rev_e'],
    deess: ['uaudio_manley_voxbox'],
    hz: ['uaudio_pultec_eqp-1a', 'uaudio_neve_1073'],
    khz: ['uaudio_a_type_multiband', 'uaudio_pultec_eqp-1a'],
    verb: ['uaudio_pure_plate', 'uaudio_emt_140', 'uaudio_lexicon_224'],
  },
  // Each Spark plug-in's own controls (names read from LUNA 3.1.3), switching on the section
  // the treatment needs: most of these ship with it off or flat.
  SETTINGS: {
    uaudio_ssl_e_channel_strip: (m, a) => [
      { match: /^DYN In$/, step: 'In' }, { match: /^EXP In$/, step: 'In' }, { match: /^EXP Select$/, step: 'Gate 1' },
      { match: /^EXP Thresh$/, normalized: lerp(0.45, 0.55, a) }, { match: /^EXP Range$/, normalized: 1 }, // measured: -10 dB takes the gaps to -87 dBFS
    ],
    uaudio_neve_1073: (m, a) => [
      { match: /^EQL$/, step: 'In' }, { match: /^HP Filt$/, step: '80 Hz' },
      // MF Gain rejects dB values; 0.5 = flat, ~27.6 dB per unit. Output: ~24 dB per unit, made up
      // so the cut doesn't just turn the vocal down (measured in LUNA renders).
      { match: /^MF Freq$/, step: '0.36 kHz' }, { match: /^MF Gain$/, normalized: lerp(0.4, 0.2, a) },
      { match: /^Output$/, normalized: 0.5 + (0.67 * (0.5 - lerp(0.4, 0.2, a)) * 27.6) / 24 },
    ],
    'uaudio_teletronix_la-2a_silver': (m, a) => [{ match: /^Peak Reduct$/, normalized: lerp(0.55, 0.8, a) }, { match: /^Gain$/, normalized: lerp(0.6, 0.66, a) }], // measured: gain ~0.61 holds the level
    uaudio_manley_voxbox: (m, a) => [
      { match: /^Comp Byp$/, step: 'Byp' }, { match: /^EQ Byp$/, step: 'Byp' }, { match: /^De Ess Byp$/, step: 'In' },
      { match: /^De Ess Sel$/, step: '6K' }, { match: /^De Ess Thr$/, normalized: lerp(0.45, 0.9, a) }, // higher = more de-essing (measured)
    ],
    'uaudio_pultec_eqp-1a': (m, a) => [{ match: /^Enable$/, step: 'In' }, { match: /^Low Freq$/, step: '100 CPS' }, { match: /^LF Boost$/, normalized: lerp(0.25, 0.5, a) }, { match: /^Output$/, normalized: 0.5 - (10.5 * lerp(0.25, 0.5, a)) / 27.5 }], // boost adds ~10.5 dB per unit; Output ~27.5 dB per unit
    uaudio_a_type_multiband: (m, a) => [{ match: /^Mode$/, step: 'Excite' }, { match: /^Amount$/, normalized: lerp(0.3, 0.6, a) }, { match: /^Mix$/, normalized: lerp(0.2, 0.4, a) }], // Air at full mix drops the low end
    uaudio_pure_plate: (m, a) => [{ match: /^Low Cut$/, step: '180 Hz' }, { match: /^Mix$/, normalized: lerp(0.55, 0.8, a) }, { match: /^Decay$/, real: lerp(1.2, 2.5, a), normalized: lerp(0.2, 0.4, a) }],
  },
};

/** The installed Spark-capable plug-in for each slot: `{ key: { id, name, authorized } }`. */
function sparkPlugins(plugins) {
  const out = {};
  for (const [key, ids] of Object.entries(SPARK.CHAIN)) {
    for (const id of ids) {
      const p = plugins.byId?.(id);
      if (p && p.installed?.value !== false && typeof p.authorized?.value === 'boolean') { out[key] = { id, name: p.name.value ?? id, authorized: p.authorized.value }; break; }
    }
  }
  return out;
}

/** Whether this user can run Pro on LUNA: at least one Spark plug-in licensed. */
function sparkCheck(plugins, { engine = 'luna' } = {}) {
  const found = engine === 'luna' && plugins ? sparkPlugins(plugins) : {};
  const licensed = Object.values(found).filter((p) => p.authorized);
  return { engine, found, licensed: licensed.length, hasSpark: licensed.length > 0, canRun: engine === 'luna' };
}

/** The standard ids with each licensed Spark plug-in swapped in. */
function sparkIds(pluginIds, check) {
  const ids = { ...pluginIds };
  for (const [key, p] of Object.entries(check.found)) if (p.authorized) ids[key] = p.id;
  return ids;
}

/**
 * The address the offer opens: https only. An Impact link (any host but uaudio.com) gets
 * subId1 set to this Add On's id unless it has one, so Impact reports which Add On earned it.
 */
function offerLink(link = SPARK.PARTNER_LINK, subId = SPARK.ADD_ON_ID) {
  let url;
  try { url = new URL(String(link ?? '').trim()); } catch { return { url: null, error: 'Not a link.' }; }
  if (url.protocol !== 'https:') return { url: null, error: 'The link must start with https://' };
  const store = url.hostname === 'uaudio.com' || url.hostname.endsWith('.uaudio.com');
  if (!store && !url.searchParams.has('subId1')) url.searchParams.set('subId1', subId);
  return { url: url.toString(), error: null, impact: !store };
}

/** Open the offer in the user's own browser: LUNA's openUrl on the desktop, a new tab on the web. */
async function openOffer(luna, url) {
  if (luna && (await luna.gui.available().catch(() => false))) return luna.gui.openUrl(url);
  globalThis.open?.(url, '_blank', 'noopener');
}

/** Swap the whole chain (standard ↔ Spark) on the track, keeping what's switched on. */
async function swapChain(session, track, oldSlots, pluginIds, measurements, active, onProgress) {
  const old = Object.values(oldSlots);
  if (old.length) await session.transaction('Vocal Doctor: change rack', async () => { for (const e of old) await e.clear(); });
  const chain = await VocalLogic.buildChain(session, track, pluginIds, onProgress);
  for (const [id, amount] of Object.entries(active)) await VocalLogic.setTreatment(session, chain.slots, id, measurements, true, amount);
  return chain;
}


// ───────── LUNA Channel (the free set on desktop LUNA) ─────────
// Desktop LUNA lists none of the web engine's standalone plug-ins: its free set is LUNA Channel,
// one plug-in with six module slots (EQ, De-Esser, Gate, Enhancer, Compressor, Reverb...) whose
// parameters carry the same names as the web plug-ins, prefixed by module. Names read from
// LUNA 3.1.3 (plugin_sdk 5.4.10).
const CHANNEL = {
  ID: 'uaudio_luna_channel',
  // Module per treatment, its slot, and the prefix its parameters carry.
  MODULES: {
    noise: { module: 'Gate', slot: 1, prefix: 'Gate ' },
    mud: { module: 'Equalizer', slot: 2, prefix: 'EQ ' },
    uneven: { module: 'Compressor', slot: 3, prefix: 'Comp ' },
    sibilance: { module: 'De-Esser', slot: 4, prefix: 'De-Esser ' },
    thin: { module: 'Enhancer', slot: 5, prefix: 'Enhancer Low ', enable: 'Enhancer Low Enable' },
    dull: { module: 'Enhancer', slot: 5, prefix: 'Enhancer High ', enable: 'Enhancer High Enable' },
    dry: { module: 'Reverb', slot: 6, prefix: 'Reverb ' },
  },
  param: (slot, name) => slot.params.find((p) => p.name.value === name),
  async step(slot, name, label) {
    const p = CHANNEL.param(slot, name), steps = p?.displayValues?.value || [];
    const at = steps.indexOf(label);
    if (at >= 0) await p.normalized.set(steps.length > 1 ? at / (steps.length - 1) : 0);
  },
  /** Insert LUNA Channel with every module loaded and powered off, as one undo step. */
  async build(session, track, onProgress) {
    const [slot] = await session.insertPlugins([{ channel: track, pluginId: CHANNEL.ID }], { name: 'Vocal Doctor: LUNA Channel' });
    await slot.controls.load();
    const mods = [...new Map(Object.values(CHANNEL.MODULES).map((m) => [m.slot, m.module])).entries()];
    await session.transaction('Vocal Doctor: LUNA Channel modules', async () => {
      for (const [i, [n, module]] of mods.entries()) {
        await CHANNEL.step(slot, `Slot ${n}`, module);
        await CHANNEL.step(slot, `Slot ${n} Power`, 'Off');
        onProgress?.(i + 1, mods.length);
      }
      await CHANNEL.step(slot, 'Enhancer Low Enable', 'Off');
      await CHANNEL.step(slot, 'Enhancer High Enable', 'Off');
    });
    return slot;
  },
  /** A treatment on or off: its settings, then its module's power. Thin and dull share the Enhancer. */
  async set(session, slot, id, measurements, on, amount) {
    const m = CHANNEL.MODULES[id];
    if (!m) return { matched: 0, missed: 0, unavailable: true };
    let result = { matched: 0, missed: 0 };
    await session.transaction(`${on ? 'Treat' : 'Untreat'}: ${VocalLogic.treatment(id).title}`, async () => {
      if (on) result = await VocalLogic.writeSettings(slot, id, measurements, amount, m.prefix);
      if (m.enable) await CHANNEL.step(slot, m.enable, on ? 'On' : 'Off');
      const shared = m.enable && Object.entries(CHANNEL.MODULES).some(([k, o]) => k !== id && o.slot === m.slot && CHANNEL.param(slot, o.enable)?.display.value === 'On');
      await CHANNEL.step(slot, `Slot ${m.slot} Power`, on || shared ? 'On' : 'Off');
    });
    return result;
  },
};

/** Desktop LUNA's free chain: LUNA Channel. Resolves to `{ slots: { channel }, missing }`. */
async function buildChannel(session, track, onProgress) {
  const slot = await CHANNEL.build(session, track, onProgress);
  return { slots: { channel: slot }, missing: ['Precision Maximizer 2'] };
}

Object.assign(VocalLogic, { CHANNEL, buildChannel });

Object.assign(VocalLogic, { SPARK, sparkPlugins, sparkCheck, sparkIds, offerLink, openOffer, swapChain });

// ───────── Which engine (Universe sites) ─────────
// Universe hosts the raw Add On folder, without the luna-engine meta tags eject-wasm adds, so
// Luna.connect() alone would wait forever for desktop LUNA. Hosted over https (not localhost,
// no ?port=/?engine=, no meta tag), boot the web engine published beside the site instead.
const WASM_ROOT = '/apps/luna/wasm/';
/** The newest engine tested with this version: the fallback when latest.json can't be read. */
const WASM_FALLBACK = '1_0_0_17';

/** `{ engine: 'wasm' }` when the page must boot the web engine itself, else null (plain connect). */
function engineChoice(loc, { hasEngineMeta = false } = {}) {
  const params = new URLSearchParams(loc.search ?? '');
  if (params.has('port') || params.has('engine') || hasEngineMeta) return null;
  const host = (loc.hostname ?? '').toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local')) return null;
  if (loc.protocol !== 'https:') return null;
  return { engine: 'wasm' };
}

/** The newest engine 1 the host publishes, from its latest.json; the tested one if not. */
async function latestEngineUrl(fetchJson) {
  try {
    const doc = await fetchJson(`${WASM_ROOT}latest.json`);
    const v = doc?.latest?.['1'];
    if (typeof v === 'string' && /^1_\d+_\d+_\d+$/.test(v)) return `${WASM_ROOT}${v}/`;
  } catch {
    // fall through to the tested engine
  }
  return `${WASM_ROOT}${WASM_FALLBACK}/`;
}

Object.assign(VocalLogic, { WASM_ROOT, WASM_FALLBACK, engineChoice, latestEngineUrl });

globalThis.VocalLogic = VocalLogic;
