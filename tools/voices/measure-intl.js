/**
 * The HD voices in languages besides English, measured: each reads three
 * held-out sentences of its language through Kokoro whole (phonemes from the
 * multilingual teacher data, tools/hdfast/kaggle/teacher-ml), and its mean
 * pitch is what voices.js lists. The readings are kept to listen to.
 *
 *   node tools/voices/measure-intl.js
 *
 * Reads .cache/models/kokoro/model.onnx and .cache/kaggle/teacher-ml-full/
 * teacher/test.jsonl; writes output/multilingual/kokoro/<voice>.wav and
 * prints the INTL table's pitches.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KOKORO_VOCAB } from '../../packages/cadence/src/data/kokoro-vocab.js';
import { estimatePitch } from '../../packages/cadence/src/dsp.js';
import { VOICES } from '../../packages/cadence/src/voices.js';
import { encodeWav } from '../../packages/cadence/src/wav.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'output/multilingual/kokoro');
const ort = await import(pathToFileURL(createRequire(join(ROOT, 'packages/cadence/package.json')).resolve('onnxruntime-web')).href);
ort.env.wasm.numThreads = 12;
const session = await ort.InferenceSession.create(await readFile(join(ROOT, '.cache/models/kokoro/model.onnx')), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
const test = (await readFile(join(ROOT, '.cache/kaggle/teacher-ml-full/teacher/test.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
await mkdir(OUT, { recursive: true });

async function table(/** @type {string} */ name) {
  const file = join(ROOT, `.cache/hdfast/voices/${name}.bin`);
  if (!existsSync(file)) {
    await mkdir(join(ROOT, '.cache/hdfast/voices'), { recursive: true });
    const res = await fetch(`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${name}.bin`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
  }
  const buf = await readFile(file);
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

const rows = [];
for (const v of VOICES.filter((x) => x.model === 'hd' && x.lang && !'ab'.includes(x.lang))) {
  const t = await table(/** @type {[string, number][]} */ (v.mix)[0][0]);
  const audio = [];
  for (const r of test.filter((x) => x.lang === v.lang).slice(0, 3)) {
    const ids = [0];
    for (const ch of r.phonemes) { const id = KOKORO_VOCAB[ch]; if (id !== undefined) ids.push(id); }
    ids.push(0);
    const row = 256 * Math.min(Math.max(ids.length - 3, 0), 509);
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      style: new ort.Tensor('float32', t.slice(row, row + 256), [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
    });
    audio.push(/** @type {Float32Array} */ (out.waveform.data), new Float32Array(7200));
  }
  const all = new Float32Array(audio.reduce((n, a) => n + a.length, 0));
  audio.reduce((o, a) => (all.set(a, o), o + a.length), 0);
  await writeFile(join(OUT, `${v.id}.wav`), Buffer.from(encodeWav(all, 24000)));
  const pitch = estimatePitch(all, 24000);
  rows.push([v.id, pitch]);
  console.log(`${v.id.padEnd(14)} ${v.language.padEnd(11)} ${pitch} Hz`);
}
console.log(`\n${rows.map(([id, p]) => `${id}: ${p}`).join(', ')}`);
