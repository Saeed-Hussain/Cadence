/**
 * The blind A/B test HD-Fast must pass before it ships: held-out sentences
 * (never trained on), each read by Cadence HD (Kokoro whole) and by HD-Fast,
 * as A and B in a random order the listener cannot see. Both are trimmed the
 * same way and set to the same loudness, so the louder one does not win for
 * being louder. Which was which is shown only once every pair is answered.
 *
 *   node tools/hdfast/abtest.js [pairs=20] [from=10] [threads=12]
 *
 * Reads .cache/hdfast/dataset/test.jsonl and the models bench.js reads;
 * writes output/hdfast/abtest/ (index.html, wav/, key.json). Open index.html.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KOKORO_VOCAB } from '../../packages/cadence/src/data/kokoro-vocab.js';
import { encodeWav } from '../../packages/cadence/src/wav.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'output/hdfast/abtest');
const SR = 24000;
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const PAIRS = Number(args.pairs ?? 20);
const FROM = Number(args.from ?? 10); // s00000–s00005 were the training run's listening samples

const ort = await import(pathToFileURL(createRequire(join(ROOT, 'packages/cadence/package.json')).resolve('onnxruntime-web')).href);
ort.env.wasm.numThreads = Number(args.threads ?? 12);
const open = async (/** @type {string} */ f) => ort.InferenceSession.create(await readFile(join(ROOT, f)), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
const whole = await open('.cache/models/kokoro/model.onnx');
const front = await open('.cache/hdfast/onnx/kokoro-front.onnx');
const back = await open('.cache/hdfast/onnx/hdfast-back-q8.onnx');

/** A voice's style table, fetched once into .cache/hdfast/voices/. */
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

/** Both readings of one sentence, as the app makes them (same ids, same style row). */
async function readings(/** @type {{phonemes: string, voice: string}} */ r) {
  const ids = [0];
  for (const ch of r.phonemes) { const id = KOKORO_VOCAB[ch]; if (id !== undefined) ids.push(id); }
  ids.push(0);
  const table = await voiceTable(r.voice);
  const row = 256 * Math.min(Math.max(ids.length - 3, 0), 509);
  const x = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new ort.Tensor('float32', table.slice(row, row + 256), [1, 256]),
    speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
  };
  const hd = /** @type {Float32Array} */ ((await whole.run(x)).waveform.data);
  const f = await front.run(x);
  const fast = /** @type {Float32Array} */ ((await back.run({ asr: f.asr, f0: f.f0, n: f.n, style: x.style })).waveform.data);
  return { hd: level(trim(hd)), fast: level(trim(fast)) };
}

/** Silence cut at both ends as the app cuts it (kokoro.js `trim`), without the pause after. */
function trim(/** @type {Float32Array} */ a) {
  let s = 0;
  let e = a.length - 1;
  while (s < e && Math.abs(a[s]) < 0.004) s++;
  while (e > s && Math.abs(a[e]) < 0.004) e--;
  return a.slice(Math.max(0, s - Math.round(SR * 0.04)), Math.min(a.length, e + Math.round(SR * 0.05)));
}

/** The same loudness for every file: RMS 0.07, with the peak kept below full scale. */
function level(/** @type {Float32Array} */ a) {
  const rms = Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length) || 1;
  const peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const gain = Math.min(0.07 / rms, 0.97 / peak);
  return a.map((v) => v * gain);
}

const test = (await readFile(join(ROOT, '.cache/hdfast/dataset/test.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
const chosen = test.slice(FROM, FROM + PAIRS);
await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'wav'), { recursive: true });

/** @type {{id: string, text: string, voice: string, fast: 'A' | 'B'}[]} */
const key = [];
for (const [i, r] of chosen.entries()) {
  const { hd, fast } = await readings(r);
  const fastIsA = Math.random() < 0.5;
  const n = String(i + 1).padStart(2, '0');
  await writeFile(join(OUT, 'wav', `${n}-A.wav`), Buffer.from(encodeWav(fastIsA ? fast : hd, SR)));
  await writeFile(join(OUT, 'wav', `${n}-B.wav`), Buffer.from(encodeWav(fastIsA ? hd : fast, SR)));
  key.push({ id: r.id, text: r.text, voice: r.voice, fast: fastIsA ? 'A' : 'B' });
  console.log(`  ${n}/${chosen.length}  ${r.voice.padEnd(11)} ${r.text.slice(0, 60)}`);
}
await writeFile(join(OUT, 'key.json'), JSON.stringify(key, null, 2));
await writeFile(join(OUT, 'index.html'), page(key));
console.log(`\nOpen ${join(OUT, 'index.html')}`);

/** The listening page: one pair at a time, answers kept in this browser, the key revealed at the end. */
function page(/** @type {typeof key} */ k) {
  // The key is in the page only so it can be revealed at the end; encoded, so a glance does not give it away.
  const sealed = Buffer.from(JSON.stringify(k.map((p) => p.fast))).toString('base64');
  const pairs = JSON.stringify(k.map((p) => ({ text: p.text, voice: p.voice })));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HD-Fast blind test</title>
<style>
:root{--bg:#fbfaf8;--card:#fff;--fg:#1f1d1a;--muted:#77716a;--line:#e6e2dc;--accent:#2f5d50;--accent-fg:#fff;--chosen:#e8f0ed}
@media (prefers-color-scheme:dark){:root{--bg:#161514;--card:#201f1d;--fg:#ecebe8;--muted:#a19b93;--line:#34322f;--accent:#7fb8a6;--accent-fg:#10201b;--chosen:#22332d}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 16px 64px}h1{font-size:22px;margin:0 0 4px}p.lead{color:var(--muted);margin:0 0 24px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px}
.meta{display:flex;justify-content:space-between;color:var(--muted);font-size:14px;margin-bottom:8px}
.text{font-size:18px;margin:0 0 20px}.players{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px}
.player{border:1px solid var(--line);border-radius:10px;padding:12px}.player b{display:block;margin-bottom:8px}audio{width:100%}
.choices{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
button:hover{border-color:var(--accent)}button.on{background:var(--chosen);border-color:var(--accent)}
button.primary{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.nav{display:flex;justify-content:space-between;margin-top:16px;gap:8px}.bar{height:4px;background:var(--line);border-radius:2px;margin:0 0 20px;overflow:hidden}
.bar i{display:block;height:100%;background:var(--accent);width:0}
table{width:100%;border-collapse:collapse;margin-top:16px;font-size:14px}td,th{text-align:left;padding:6px 4px;border-bottom:1px solid var(--line)}
.big{font-size:20px;margin:0 0 8px}.hidden{display:none}
@media (max-width:520px){.players,.choices{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Blind listening test</h1>
<p class="lead">Each sentence is read twice, by two versions of Cadence HD, in a random order. Listen to A and B, then pick the one that sounds better, or "Same" if you cannot tell. Which was which is shown at the end.</p>
<div class="bar"><i id="progress"></i></div>
<section id="test" class="card">
  <div class="meta"><span id="count"></span><span id="voice"></span></div>
  <p class="text" id="text"></p>
  <div class="players">
    <div class="player"><b>A</b><audio id="a" controls preload="auto"></audio></div>
    <div class="player"><b>B</b><audio id="b" controls preload="auto"></audio></div>
  </div>
  <div class="choices">
    <button data-v="A">A is better</button><button data-v="same">Same</button><button data-v="B">B is better</button>
  </div>
  <div class="nav"><button id="prev">Previous</button><button id="next" class="primary">Next</button></div>
</section>
<section id="done" class="card hidden">
  <p class="big" id="summary"></p>
  <p id="detail" style="color:var(--muted)"></p>
  <div class="nav"><button id="copy" class="primary">Copy the result</button><button id="again">Start over</button></div>
  <table><thead><tr><th>#</th><th>Sentence</th><th>You chose</th><th>HD-Fast was</th></tr></thead><tbody id="rows"></tbody></table>
</section>
</main><script>
const PAIRS = ${pairs};
const KEY = JSON.parse(atob('${sealed}'));
const STORE = 'cadence-abtest-${Date.now().toString(36)}';
let answers = [];
try { answers = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch {}
let i = Math.min(answers.filter(Boolean).length, PAIRS.length - 1);
const $ = (id) => document.getElementById(id);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(answers)); } catch {} };
const n = (k) => String(k + 1).padStart(2, '0');
function show() {
  if (answers.filter(Boolean).length === PAIRS.length && i >= PAIRS.length) return reveal();
  $('test').classList.remove('hidden'); $('done').classList.add('hidden');
  $('count').textContent = 'Sentence ' + (i + 1) + ' of ' + PAIRS.length;
  $('voice').textContent = PAIRS[i].voice;
  $('text').textContent = PAIRS[i].text;
  $('a').src = 'wav/' + n(i) + '-A.wav'; $('b').src = 'wav/' + n(i) + '-B.wav';
  document.querySelectorAll('.choices button').forEach((b) => b.classList.toggle('on', answers[i] === b.dataset.v));
  $('prev').disabled = i === 0;
  $('next').textContent = i === PAIRS.length - 1 ? 'See the result' : 'Next';
  $('next').disabled = !answers[i];
  $('progress').style.width = (100 * answers.filter(Boolean).length / PAIRS.length) + '%';
}
function reveal() {
  $('test').classList.add('hidden'); $('done').classList.remove('hidden'); $('progress').style.width = '100%';
  let fast = 0, hd = 0, same = 0; const rows = [];
  answers.forEach((a, k) => {
    const won = a === 'same' ? 'same' : a === KEY[k] ? 'HD-Fast' : 'HD';
    if (won === 'HD-Fast') fast++; else if (won === 'HD') hd++; else same++;
    rows.push('<tr><td>' + (k + 1) + '</td><td>' + PAIRS[k].text.replace(/</g, '&lt;') + '</td><td>' + (a === 'same' ? 'Same' : a + ' (' + won + ')') + '</td><td>' + KEY[k] + '</td></tr>');
  });
  $('summary').textContent = 'HD-Fast preferred ' + fast + ', old HD preferred ' + hd + ', same ' + same + '.';
  $('detail').textContent = fast >= hd ? 'HD-Fast held its own against the old HD.' : 'The old HD was preferred more often.';
  $('rows').innerHTML = rows.join('');
  $('copy').onclick = () => { navigator.clipboard?.writeText('Blind test: ' + $('summary').textContent + ' Pairs: ' + answers.map((a, k) => (k + 1) + '=' + (a === 'same' ? 'same' : a === KEY[k] ? 'fast' : 'hd')).join(' ')).then(() => { $('copy').textContent = 'Copied'; }, () => {}); };
}
document.querySelectorAll('.choices button').forEach((b) => b.onclick = () => { answers[i] = b.dataset.v; save(); show(); });
$('prev').onclick = () => { if (i > 0) { i--; show(); } };
$('next').onclick = () => { if (!answers[i]) return; i++; if (i >= PAIRS.length) { i = PAIRS.length; reveal(); } else show(); };
$('again').onclick = () => { answers = []; save(); i = 0; show(); };
// Playing one pauses the other, so they are never heard on top of each other.
$('a').onplay = () => $('b').pause(); $('b').onplay = () => $('a').pause();
show();
</script></body></html>
`;
}
