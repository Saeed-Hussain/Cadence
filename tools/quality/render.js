/**
 * Step one of measuring quality: the same sentences read by each of Cadence's
 * voices engines, to be scored on Kaggle (kaggle/score.py) for intelligibility
 * (Whisper's word error rate) and naturalness (UTMOS).
 *
 *   node tools/quality/render.js [threads=12]
 *
 * Sentences: 100 held out from HD-Fast's training (.cache/hdfast/dataset/
 * test.jsonl), and HARD below, written to catch misreadings (numbers, dates,
 * money, abbreviations, names, words read two ways). Each engine reads the
 * text through Cadence's own front end, as in the app.
 *
 * Engines: swift (Piper LibriTTS-R, ten library voices in turn), hd (Kokoro
 * whole) and hdfast (Kokoro's front half and HD-Fast's 8-bit back half), with
 * the voice test.jsonl gives each sentence.
 *
 * Writes .cache/quality/upload/: {engine}/{id}.wav, sentences.json and the
 * Kaggle dataset's metadata.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KOKORO_VOCAB } from '../../packages/cadence/src/data/kokoro-vocab.js';
import { kokoroPhonemes, loadLexicon } from '../../packages/cadence/src/g2p.js';
import { loadPiper } from '../../packages/cadence/src/piper.js';
import { VOICES } from '../../packages/cadence/src/voices.js';
import { encodeWav } from '../../packages/cadence/src/wav.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, '.cache/quality/upload');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));

/** Sentences a reader stumbles on. */
const HARD = [
  'The invoice for $1,249.99 is due on March 3rd, 2027.',
  'Call me at 555-0142 between 9:30 and 11 am.',
  'In 1984, the population was 2.4 million; by 2020 it had grown 17%.',
  'Dr. Patel lives on St. James St., near the old mill.',
  'I read the book yesterday, and I will read it again tomorrow.',
  'The wind was too strong to wind the sails.',
  'She wound the bandage around the wound.',
  'The lead singer held a bar of lead.',
  'They live near the live music venue.',
  'Please record the record in the record book.',
  'The CEO of NASA met the UN delegation at 4 pm.',
  'Version 2.0 runs 3x faster on the GPU than on the CPU.',
  'It was -5°C in Oslo and 31°C in Dubai on the same day.',
  'Only 3/4 of the team joined the call on 12/05/2026.',
  'Turn on the Wi-Fi, open YouTube, and share the link on LinkedIn.',
  'Siobhan, Niamh and Saoirse flew from Dublin to Reykjavik.',
  'The colonel ordered quinoa, gnocchi and a croissant.',
  'He scored 98.6 points in the 4th quarter of game 7.',
  'We need 250 ml of milk, 2 tbsp of sugar and a pinch of salt.',
  'The meeting moved from Tuesday the 14th to Friday the 17th.',
  'World War II ended in 1945, and Queen Elizabeth II was crowned in 1953.',
  'The project costs about £3.5 million, or €4.1 million.',
  'Visit cadence.ai/docs or email help@example.com for support.',
  'Wow! Did you really finish all 1,000 pages in a week?',
  'The suspect was arrested at 2:15 a.m. on Highway 101.',
  'Our Q3 revenue rose 12.5% year over year.',
  'The patient’s heart rate was 72 bpm and her temperature 37.2 degrees.',
  'Mr. and Mrs. O’Brien bought a 3-bedroom house for $450k.',
  'Is it pronounced tomato or tomato? Either way, I like them.',
  'The data, though incomplete, suggest a clear trend.',
];

const ort = await import(pathToFileURL(createRequire(join(ROOT, 'packages/cadence/package.json')).resolve('onnxruntime-web')).href);
ort.env.wasm.numThreads = Number(args.threads ?? 12);
await loadLexicon();
const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
const open = async (/** @type {string} */ f) => ort.InferenceSession.create(await readFile(join(ROOT, f)), opts);

const swift = await loadPiper({
  ort,
  model: await readFile(join(ROOT, '.cache/models/en_US-libritts_r-medium.onnx')),
  config: JSON.parse(await readFile(join(ROOT, '.cache/models/en_US-libritts_r-medium.onnx.json'), 'utf8')),
  sessionOptions: opts,
});
const whole = await open('.cache/models/kokoro/model.onnx');
const front = await open('.cache/hdfast/onnx/kokoro-front.onnx');
const back = await open('.cache/hdfast/onnx/hdfast-back-q8.onnx');
const swiftVoices = VOICES.filter((v) => v.model === 'swift').slice(0, 10);

/** A Kokoro voice's style table, fetched once into .cache/hdfast/voices/. */
async function voiceTable(/** @type {string} */ voice) {
  const file = join(ROOT, `.cache/hdfast/voices/${voice}.bin`);
  if (!existsSync(file)) {
    await mkdir(join(ROOT, '.cache/hdfast/voices'), { recursive: true });
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${voice}.bin`);
        if (!res.ok) throw new Error(`${voice}: HTTP ${res.status}`);
        await writeFile(file, Buffer.from(await res.arrayBuffer()));
        break;
      } catch (e) {
        if (attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, 3000 * attempt));
      }
    }
  }
  const buf = await readFile(file);
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

/** Kokoro's inputs for a text, as the app builds them. */
async function kokoroInputs(/** @type {string} */ text, /** @type {string} */ voice, /** @type {'a' | 'b'} */ lang) {
  const ids = [0];
  for (const ch of kokoroPhonemes(text, lang)) { const id = KOKORO_VOCAB[ch]; if (id !== undefined) ids.push(id); }
  ids.push(0);
  const table = await voiceTable(voice);
  const row = 256 * Math.min(Math.max(ids.length - 3, 0), 509);
  return {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.slice(0, 512), BigInt), [1, Math.min(ids.length, 512)]),
    style: new ort.Tensor('float32', table.slice(row, row + 256), [1, 256]),
    speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
  };
}

const held = (await readFile(join(ROOT, '.cache/hdfast/dataset/test.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l)).slice(30, 130);
const hdVoices = held.map((r) => ({ voice: r.voice, lang: r.lang }));
const sentences = [
  ...held.map((r) => ({ id: r.id, set: 'held-out', text: r.text, voice: r.voice, lang: r.lang })),
  ...HARD.map((text, i) => ({ id: `h${String(i).padStart(2, '0')}`, set: 'hard', text, ...hdVoices[i % hdVoices.length] })),
];

await rm(OUT, { recursive: true, force: true });
for (const e of ['swift', 'hd', 'hdfast']) await mkdir(join(OUT, e), { recursive: true });
const took = { swift: 0, hd: 0, hdfast: 0 };
const seconds = { swift: 0, hd: 0, hdfast: 0 };
for (const [i, s] of sentences.entries()) {
  const sv = swiftVoices[i % swiftVoices.length];
  let t = performance.now();
  const a = await swift.speak(s.text, { speaker: /** @type {any} */ (sv).speaker });
  took.swift += performance.now() - t; seconds.swift += a.length / swift.sampleRate;
  await writeFile(join(OUT, 'swift', `${s.id}.wav`), Buffer.from(encodeWav(a, swift.sampleRate)));

  const x = await kokoroInputs(s.text, s.voice, s.lang);
  t = performance.now();
  const hd = /** @type {Float32Array} */ ((await whole.run(x)).waveform.data);
  took.hd += performance.now() - t; seconds.hd += hd.length / 24000;
  await writeFile(join(OUT, 'hd', `${s.id}.wav`), Buffer.from(encodeWav(hd, 24000)));

  t = performance.now();
  const f = await front.run(x);
  const fast = /** @type {Float32Array} */ ((await back.run({ asr: f.asr, f0: f.f0, n: f.n, style: x.style })).waveform.data);
  took.hdfast += performance.now() - t; seconds.hdfast += fast.length / 24000;
  await writeFile(join(OUT, 'hdfast', `${s.id}.wav`), Buffer.from(encodeWav(fast, 24000)));

  Object.assign(s, { swiftVoice: sv.id });
  if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${sentences.length}`);
}
await writeFile(join(OUT, 'sentences.json'), JSON.stringify(sentences, null, 1));
await writeFile(join(OUT, 'dataset-metadata.json'), JSON.stringify({ title: 'cadence-quality-audio', id: 'saeedhussain56/cadence-quality-audio', licenses: [{ name: 'CC-BY-4.0' }] }));
for (const e of /** @type {const} */ (['swift', 'hd', 'hdfast'])) {
  console.log(`${e.padEnd(7)} ${seconds[e].toFixed(0)} s of speech in ${(took[e] / 1000).toFixed(0)} s · ${(took[e] / 1000 / seconds[e]).toFixed(3)} of real time (one sentence at a time, ${ort.env.wasm.numThreads} threads)`);
}
