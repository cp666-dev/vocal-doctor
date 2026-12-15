// Runs against Luna.MockEngine: no LUNA needed. `npm test`.
import { describe, expect, it } from 'vitest';
import { Luna } from '@uaudio/luna-builder-sdk';

globalThis.Luna = Luna; // logic.js is a classic script that reads the Luna global
await import('../logic.js');
const logic = globalThis.VocalLogic;

// Measurements as analysis.js reports them, for a vocal with every problem and one with none.
const SICK = {
  duration: 30,
  frames: 1290,
  voiced: 900,
  peakDb: -2,
  loudDb: -14,
  noiseFloorDb: -52,
  gapSeconds: 6,
  levelSpreadDb: 20,
  rumbleDb: -12,
  bodyDb: -22,
  mudDb: -2,
  presenceDb: -9,
  airDb: -34,
  sibilantMoments: Array.from({ length: 12 }, (_, i) => ({ start: 2 + i * 2, end: 2.1 + i * 2, db: -3 })),
  decaySeconds: 0.08,
};
const HEALTHY = { ...SICK, noiseFloorDb: -95, levelSpreadDb: 8, rumbleDb: -40, bodyDb: -8, mudDb: -12, airDb: -18, sibilantMoments: [], decaySeconds: 0.6, loudDb: -9 };

const PLUGINS = [
  ['uaudio_gate', 'Gate'],
  ['uaudio_qi_eq', 'LUNA Channel EQ'],
  ['uaudio_precision_eq_compressor_2', 'Precision EQ/Compressor 2'],
  ['uaudio_precision_deesser_2', 'Precision De-Esser 2'],
  ['uaudio_precision_enhancer_hz_2', 'Precision Enhancer Hz 2'],
  ['uaudio_precision_enhancer_khz_2', 'Precision Enhancer kHz 2'],
  ['uaudio_qi_reverb', 'LUNA Channel Reverb'],
  ['uaudio_precision_maximizer_2', 'Precision Maximizer 2'],
];

async function connected({ plugins = PLUGINS } = {}) {
  const engine = new Luna.MockEngine();
  for (const [id, name] of plugins) engine.addPlugin(id, { name, manufacturer: 'Universal Audio' });
  engine.addSession('abc', { name: 'Demo', tracks: ['Vocal'] });
  await engine.settled();
  const luna = await Luna.connect({ port_: engine.port() });
  const session = await luna.session();
  return { engine, luna, session };
}

/** A stand-in Control, for parameter matching without a real plug-in. */
function param(name, { discrete = false, failReal = false, steps } = {}) {
  const p = { name: { value: name }, discrete: { value: discrete || !!steps }, displayValues: { value: steps }, writes: [] };
  p.real = { set: async (v) => (failReal ? Promise.reject(new Error('range')) : p.writes.push(['real', v?.value ?? v])) };
  p.normalized = { set: async (v) => p.writes.push(['normalized', v]) };
  return p;
}

describe('diagnosis', () => {
  it('finds every problem in a sick vocal, worst first', () => {
    const cards = logic.diagnose(SICK);
    const found = cards.filter((c) => c.found).map((c) => c.id);
    expect(found).toEqual(expect.arrayContaining(['noise', 'mud', 'uneven', 'sibilance', 'thin', 'dull', 'dry']));
    const severities = cards.filter((c) => c.found).map((c) => c.severity);
    expect(severities).toEqual([...severities].sort((a, b) => b - a));
    expect(cards.find((c) => c.id === 'sibilance').markers).toHaveLength(12);
    expect(cards.find((c) => c.id === 'sibilance').evidence).toMatch(/12 harsh moments/);
  });

  it('calls a healthy vocal healthy', () => {
    expect(logic.diagnose(HEALTHY).filter((c) => c.found && !c.pro)).toEqual([]);
    expect(logic.diagnose(HEALTHY).every((c) => c.evidence === '' || c.found)).toBe(true);
  });

  it('reports nothing for silence', () => {
    expect(logic.diagnose({ duration: 3, frames: 0, voiced: 0 })).toEqual([]);
  });

  it('is never wrong about a missing measurement', () => {
    const cards = logic.diagnose({ ...SICK, noiseFloorDb: undefined, decaySeconds: undefined });
    expect(cards.find((c) => c.id === 'noise').found).toBe(false);
    expect(cards.find((c) => c.id === 'dry').found).toBe(false);
  });
});

describe('plans (Pro is cosmetic)', () => {
  it('lets Free switch on three treatments, not a fourth', () => {
    const active = new Set(['noise', 'mud', 'uneven']);
    expect(logic.canTreat('sibilance', active, 'free')).toEqual({ ok: false, reason: 'limit' });
    expect(logic.canTreat('noise', active, 'free')).toEqual({ ok: true });
    expect(logic.canTreat('sibilance', active, 'pro')).toEqual({ ok: true });
  });

  it('keeps Pro-only treatments for Pro', () => {
    expect(logic.canTreat('loud', new Set(), 'free')).toEqual({ ok: false, reason: 'pro' });
    expect(logic.canTreat('loud', new Set(), 'pro')).toEqual({ ok: true });
  });
});

describe('settings', () => {
  it('writes plug-in units where it can, normalized where it cannot', async () => {
    const thresh = param('Thresh');
    const ratio = param('Ratio', { failReal: true });
    const r = await logic.writeSettings({ params: [param('Attack'), thresh, ratio] }, 'uneven', SICK, 0.5);
    expect(r).toEqual({ matched: 2, missed: 2 }); // no AutoGain or Dyn Lvl on this stand-in
    expect(thresh.writes).toEqual([['real', -14 - 10]]);
    expect(ratio.writes[0][0]).toBe('normalized');
    expect(ratio.writes[0][1]).toBeCloseTo(0.425);
  });

  it('sets UA Gate by normalized value, as it reports no units', async () => {
    const thresh = param('Threshold');
    const reject = param('Reject');
    await logic.writeSettings({ params: [param('Holdoff'), thresh, reject] }, 'noise', SICK, 0.5);
    expect(thresh.writes[0][0]).toBe('normalized');
    expect(reject.writes[0][1]).toBeCloseTo(1);
  });

  it('counts the settings it could not place', async () => {
    const r = await logic.writeSettings({ params: [param('Mix')] }, 'sibilance', SICK, 0.5);
    expect(r).toEqual({ matched: 0, missed: 1 });
  });

  it('turns LUNA Channel EQ band 1 into a low cut and cuts band 3 at 320 Hz', async () => {
    const names = ['Band 1 Type', 'Band 1 Frequency', 'Band 3 On', 'Band 3 Frequency', 'Band 3 Gain'];
    const p = Object.fromEntries(names.map((n) => [n, param(n, { steps: /Type/.test(n) ? ['Bell', 'Low Shelf', 'High Shelf', 'Low Cut'] : /On/.test(n) ? ['Off', 'On'] : undefined })]));
    const r = await logic.writeSettings({ params: Object.values(p) }, 'mud', SICK, 1);
    expect(r).toEqual({ matched: 5, missed: 0 });
    expect(p['Band 1 Type'].writes).toEqual([['normalized', 1]]);
    expect(p['Band 3 On'].writes).toEqual([['normalized', 1]]);
    expect(p['Band 3 Frequency'].writes).toEqual([['real', 320]]);
    expect(p['Band 3 Gain'].writes).toEqual([['real', -9]]);
  });
});

describe('level match', () => {
  it('learns how much louder the treatment is', () => {
    const lm = new logic.LevelMatch();
    expect(lm.offsetDb()).toBe(0);
    for (let i = 0; i < 20; i++) {
      lm.feed(0.5, false);
      lm.feed(0.25, true);
      lm.feed(0, true); // silence is ignored
    }
    expect(lm.offsetDb()).toBeCloseTo(6.02, 1);
  });

  it('takes the applied offset back out of what it hears', () => {
    const lm = new logic.LevelMatch();
    for (let i = 0; i < 20; i++) {
      lm.feed(0.5, false);
      lm.feed(0.5, true, 6.02); // bypassed, already lifted by 6 dB
    }
    expect(lm.offsetDb()).toBeCloseTo(6.02, 1);
  });
});

describe('on the engine', () => {
  it('finds all eight plug-ins in the catalog', async () => {
    const { luna } = await connected();
    const ids = await logic.resolvePlugins(luna);
    expect(Object.keys(ids)).toHaveLength(8);
    expect(ids.deess).toBe('uaudio_precision_deesser_2');
  });

  it('carries on without a plug-in the engine lacks', async () => {
    const { luna, session } = await connected({ plugins: PLUGINS.filter(([id]) => id !== 'uaudio_qi_reverb') });
    const ids = await logic.resolvePlugins(luna);
    expect(ids.verb).toBeUndefined();
    const { slots, missing } = await logic.buildChain(session, session.tracks.items[0], ids);
    expect(missing).toEqual(['LUNA Channel Reverb']);
    expect(await logic.setTreatment(session, slots, 'dry', SICK, true, 0.5)).toMatchObject({ unavailable: true });
  });

  it('inserts the chain in order, bypassed, as one undo step', async () => {
    const { engine, luna, session } = await connected();
    const track = session.tracks.items[0];
    await track.loadStrip();
    const { slots, missing } = await logic.buildChain(session, track, await logic.resolvePlugins(luna));
    await engine.settled();
    expect(missing).toEqual([]);
    expect(logic.CHAIN.map((c) => slots[c.key].pluginId.value)).toEqual(PLUGINS.map(([id]) => id));
    expect(engine.transactions.filter((t) => t === 'commit')).toHaveLength(2); // insert, bypass
  });

  it('reports rack progress as the plug-ins load', async () => {
    const { luna, session } = await connected();
    const seen = [];
    await logic.buildChain(session, session.tracks.items[0], await logic.resolvePlugins(luna), (done, total) => seen.push([done, total]));
    expect(seen.at(-1)).toEqual([8, 8]);
    expect(seen.every(([d], i) => i === 0 || d >= seen[i - 1][0])).toBe(true);
  });

  it('switches a treatment on and off, one undo step each', async () => {
    const { engine, luna, session } = await connected();
    const track = session.tracks.items[0];
    const { slots } = await logic.buildChain(session, track, await logic.resolvePlugins(luna));
    await engine.settled();
    const before = engine.transactions.length;
    const bypassed = () => logic.CHAIN.map((c) => slots[c.key].bypass.on);
    expect(bypassed().every(Boolean)).toBe(true); // every slot starts bypassed
    await logic.setTreatment(session, slots, 'sibilance', SICK, true, 0.6);
    await engine.settled();
    expect(slots.deess.bypass.on).toBe(false);
    expect(bypassed().filter((b) => !b)).toHaveLength(1);
    await logic.setTreatment(session, slots, 'sibilance', SICK, false, 0.6);
    await engine.settled();
    expect(slots.deess.bypass.on).toBe(true);
    expect(engine.transactions.slice(before)).toEqual(['begin', 'commit', 'begin', 'commit']);
  });
});

describe('Spark (Pro)', () => {
  const plug = (name, id, authorized, installed = true) => ({ name: { value: name }, pluginId: { value: id }, authorized: { value: authorized }, installed: { value: installed } });
  const catalog = (list) => ({ byId: (id) => list.find((p) => p.pluginId.value === id) });
  const ids = { gate: 'uaudio_gate', eq: 'uaudio_qi_eq', comp: 'uaudio_precision_eq_compressor_2', verb: 'uaudio_qi_reverb' };

  it('finds licensed Spark plug-ins and swaps them into the chain', () => {
    const c = logic.sparkCheck(catalog([plug('LA-2A Silver Compressor', 'uaudio_teletronix_la-2a_silver', true), plug('Lexicon 224', 'uaudio_lexicon_224', false)]));
    expect(c).toMatchObject({ hasSpark: true, licensed: 1, canRun: true });
    expect(logic.sparkIds(ids, c)).toEqual({ ...ids, comp: 'uaudio_teletronix_la-2a_silver' });
  });

  it('offers Spark when nothing is licensed', () => {
    expect(logic.sparkCheck(catalog([plug('Lexicon 224', 'uaudio_lexicon_224', false)])).hasSpark).toBe(false);
  });

  it('never runs Spark on the web engine', () => {
    expect(logic.sparkCheck(catalog([plug('LA-2A Silver Compressor', 'uaudio_teletronix_la-2a_silver', true)]), { engine: 'wasm' })).toMatchObject({ hasSpark: false, canRun: false });
  });

  it('opens the Spark Monthly cart, tagging Impact links with the Add On id', () => {
    expect(logic.offerLink()).toMatchObject({ impact: true, url: 'https://universalaudio.pxf.io/c/6580323/3133407/39245?u=https%3A%2F%2Fwww.uaudio.com%2Fcart%3Fitem%3D39735974068313&subId1=com.cp.vocal_doctor' });
    expect(logic.offerLink(logic.SPARK.CART_URL)).toMatchObject({ url: logic.SPARK.CART_URL, impact: false });
    expect(logic.offerLink('https://uaudio.pxf.io/abc').url).toBe('https://uaudio.pxf.io/abc?subId1=com.cp.vocal_doctor');
    expect(logic.offerLink('http://example.com').error).toMatch(/https/);
  });
});

describe('engine choice (Universe sites)', () => {
  const loc = (url) => { const u = new URL(url); return { search: u.search, hostname: u.hostname, protocol: u.protocol }; };

  it('boots the web engine when hosted over https with nothing else to go on', () => {
    expect(logic.engineChoice(loc('https://universe-sites.stage.uaudio.com/sites/com.cp.vocal_doctor/index.html'))).toEqual({ engine: 'wasm' });
  });

  it('leaves LUNA, local serving, explicit engines and ejected pages to Luna.connect()', () => {
    expect(logic.engineChoice(loc('https://universe-sites.stage.uaudio.com/sites/x/index.html?port=4718'))).toBeNull();
    expect(logic.engineChoice(loc('https://universe-sites.stage.uaudio.com/sites/x/index.html?engine=mock'))).toBeNull();
    expect(logic.engineChoice(loc('https://universe-sites.stage.uaudio.com/sites/x/'), { hasEngineMeta: true })).toBeNull();
    expect(logic.engineChoice(loc('http://localhost:8790/index.html'))).toBeNull();
    expect(logic.engineChoice(loc('https://127.0.0.1/index.html'))).toBeNull();
    expect(logic.engineChoice(loc('http://example.com/index.html'))).toBeNull();
    expect(logic.engineChoice({ search: '', hostname: '', protocol: 'file:' })).toBeNull();
  });

  it('takes the latest engine 1 from latest.json, or the tested one', async () => {
    expect(await logic.latestEngineUrl(async () => ({ schema: 1, latest: { 1: '1_0_0_19' } }))).toBe('/apps/luna/wasm/1_0_0_19/');
    expect(await logic.latestEngineUrl(async () => { throw new Error('404'); })).toBe('/apps/luna/wasm/1_0_0_17/');
    expect(await logic.latestEngineUrl(async () => ({ latest: { 1: '../evil' } }))).toBe('/apps/luna/wasm/1_0_0_17/');
    expect(await logic.latestEngineUrl(async () => ({ latest: { 2: '2_0_0_1' } }))).toBe('/apps/luna/wasm/1_0_0_17/');
  });
});
