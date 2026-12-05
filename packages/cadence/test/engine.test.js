import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, MODELS, VOICES, encodeWav, estimatePitch, matchPitch } from '../src/index.js';
import { SPEAKERS } from '../src/data/libritts-speakers.js';

const swift = VOICES.filter((v) => v.model === 'swift');
const hd = VOICES.filter((v) => v.model === 'hd');

test('every speaker in the fast model is in the library, once', () => {
  assert.equal(SPEAKERS.length, 904);
  assert.equal(swift.length, SPEAKERS.length);
  const indices = new Set(swift.map((v) => v.speaker));
  assert.equal(indices.size, swift.length);
  for (const i of indices) assert.ok(Number.isInteger(i) && i >= 0 && i < 904, `speaker ${i}`);
});

test('the HD voices in other languages are Kokoro\'s, Urdu read by the Hindi ones', () => {
  const intl = hd.filter((v) => v.lang !== 'a' && v.lang !== 'b');
  assert.equal(intl.length, 30);
  for (const v of intl) {
    assert.ok(LANGUAGES[v.lang], v.id);
    assert.equal(v.mix.length, 1, v.id);
    // Urdu has no embeddings of its own; every other voice is its own.
    assert.equal(v.mix[0][0], v.lang === 'u' ? `h${v.id[1]}_${v.mix[0][0].slice(3)}` : v.id, v.id);
    assert.ok(v.pitch > 80 && v.pitch < 400, `${v.id} ${v.pitch}`);
  }
  assert.deepEqual([...new Set(intl.map((v) => v.language))].sort(), ['Chinese', 'French', 'Hindi', 'Italian', 'Japanese', 'Portuguese', 'Spanish', 'Urdu']);
});

test('the HD voices are the 28 Kokoro originals plus blends of them', () => {
  const originals = hd.filter((v) => v.kind === 'original' && (v.lang === 'a' || v.lang === 'b'));
  assert.equal(originals.length, 28);
  for (const v of originals) {
    assert.deepEqual(v.mix, [[v.id, 1]]);
    assert.ok(v.lang === 'a' || v.lang === 'b');
  }
  const blends = hd.filter((v) => v.kind === 'blend');
  assert.ok(blends.length >= 20, `${blends.length} blends`);
  const byId = new Map(originals.map((v) => [v.id, v]));
  for (const v of blends) {
    // Two real originals, weights summing to one, never mixing accent or gender.
    assert.equal(v.mix.length, 2, v.id);
    assert.ok(Math.abs(v.mix.reduce((t, [, w]) => t + w, 0) - 1) < 1e-9, v.id);
    for (const [o] of v.mix) {
      const src = byId.get(o);
      assert.ok(src, `${v.id} mixes unknown ${o}`);
      assert.equal(src.lang, v.lang, v.id);
      assert.equal(src.gender, v.gender, v.id);
    }
  }
});

test('ids and names are unique across the whole library', () => {
  assert.equal(new Set(VOICES.map((v) => v.id)).size, VOICES.length);
  assert.equal(new Set(VOICES.map((v) => v.name)).size, VOICES.length);
});

test('labels follow the measurements', () => {
  for (const v of swift) {
    if (v.gender === 'female') assert.ok(v.pitch >= 165, `${v.id} ${v.pitch}`);
    if (v.gender === 'male') assert.ok(v.pitch < 145, `${v.id} ${v.pitch}`);
  }
  // A library that is all one gender means the measurement went wrong.
  const female = swift.filter((v) => v.gender === 'female').length;
  const male = swift.filter((v) => v.gender === 'male').length;
  assert.ok(female > 100 && male > 100, `female ${female}, male ${male}`);
});

test('every voice belongs to a model the engine knows', () => {
  const ids = new Set(MODELS.map((m) => m.id));
  for (const v of VOICES) assert.ok(ids.has(v.model), v.id);
});

test('pitch matching returns the nearest Swift voice', () => {
  for (const target of [95, 130, 180, 240]) {
    const got = matchPitch(target);
    assert.equal(got.model, 'swift');
    const best = Math.min(...swift.filter((v) => v.pitch > 0).map((v) => Math.abs(v.pitch - target)));
    assert.equal(Math.abs(got.pitch - target), best);
  }
});

test('pitch estimate recovers a pure tone', () => {
  for (const f of [110, 210]) {
    const s = new Float32Array(24000).map((_, i) => Math.sin((2 * Math.PI * f * i) / 24000) + 0.4 * Math.sin((4 * Math.PI * f * i) / 24000));
    const est = estimatePitch(s, 24000);
    assert.ok(Math.abs(est - f) / f < 0.05, `${f} -> ${est}`);
  }
});

test('wav header is well formed', () => {
  const wav = encodeWav(new Float32Array(100), 24000);
  assert.equal(wav.length, 244);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
});
