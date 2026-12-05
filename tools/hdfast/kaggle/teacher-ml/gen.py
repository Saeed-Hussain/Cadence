# HD-Fast, many languages: the teacher's data for every language Kokoro-82M
# speaks besides English: Spanish, French, Hindi, Italian, Brazilian
# Portuguese, Japanese and Mandarin. Sentences come from Tatoeba (CC BY 2.0
# FR); Kokoro phonemises them the way its own pipeline does (misaki: eSpeak NG
# for the European languages and Hindi, its own G2P for Japanese and Chinese;
# used here only to make training data, never shipped) and reads each in one
# of that language's voices, in turn.
#
# Urdu has no Kokoro voices of its own. Spoken Urdu and Hindi are one
# language in sound, so Urdu text, phonemised by eSpeak NG's Urdu rules, is
# read by the Hindi voices.
#
# Output (/kaggle/working/teacher/), in the format of ../teacher/gen.py with a
# language per sentence: shard_<gpu>_<n>.npz, and test.jsonl plus test/<id>.wav,
# 30 held-out sentences a language.
import bz2, collections, csv, glob, io, json, os, random, subprocess, sys, time, urllib.request

PER_LANG = int(os.environ.get('PER_LANG', '4000'))
TEST_PER_LANG = 30
# Kokoro's language code → Tatoeba's, its G2P, and sentence lengths (characters) worth reading.
LANGS = {
    'e': ('spa', 'es', (20, 220)), 'f': ('fra', 'fr-fr', (20, 220)), 'h': ('hin', 'hi', (12, 200)),
    'i': ('ita', 'it', (20, 220)), 'p': ('por', 'pt-br', (20, 220)), 'j': ('jpn', 'ja', (6, 80)), 'z': ('cmn', 'zh', (6, 80)),
    'u': ('urd', 'ur', (12, 200)),
}
# Whose voices read a language: its own, except Urdu's, which are Hindi's.
VOICE_PREFIX = {'u': 'h'}
OUT = '/kaggle/working/teacher'

WORKER = r'''
import json, os, sys, time, types, wave
import numpy as np, torch
sys.modules['misaki.en'] = types.ModuleType('misaki.en'); sys.modules['misaki.en'].MToken = object
from kokoro import KModel
from huggingface_hub import hf_hub_download

part, parts, corpus, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4]
dev = 'cuda'
model = KModel(repo_id='hexgrad/Kokoro-82M').to(dev).eval()
vocab = model.vocab
packs = {}
def pack(v):
    if v not in packs:
        packs[v] = torch.load(hf_hub_download('hexgrad/Kokoro-82M', f'voices/{v}.pt'), weights_only=True).to(dev)
    return packs[v]

@torch.no_grad()
def speak(ps, voice):
    ids = [0] + [vocab[c] for c in ps if c in vocab] + [0]
    ref_s = pack(voice)[len(ids) - 3]
    m = model
    input_ids = torch.LongTensor([ids]).to(dev)
    lengths = torch.full((1,), len(ids), device=dev, dtype=torch.long)
    mask = torch.zeros((1, len(ids)), dtype=torch.bool, device=dev)
    d_en = m.bert_encoder(m.bert(input_ids, attention_mask=(~mask).int())).transpose(-1, -2)
    s = ref_s[:, 128:]
    d = m.predictor.text_encoder(d_en, s, lengths, mask)
    x, _ = m.predictor.lstm(d)
    pred_dur = torch.round(torch.sigmoid(m.predictor.duration_proj(x)).sum(axis=-1)).clamp(min=1).long().squeeze(0)
    idx = torch.repeat_interleave(torch.arange(len(ids), device=dev), pred_dur)
    aln = torch.zeros((len(ids), idx.shape[0]), device=dev); aln[idx, torch.arange(idx.shape[0])] = 1
    aln = aln.unsqueeze(0)
    F0, N = m.predictor.F0Ntrain(d.transpose(-1, -2) @ aln, s)
    audio = m.decoder(m.text_encoder(input_ids, lengths, mask) @ aln, F0, N, ref_s[:, :128]).squeeze()
    return audio.float().cpu().numpy(), pred_dur.cpu().numpy(), F0.squeeze().float().cpu().numpy(), N.squeeze().float().cpu().numpy()

pcm = lambda a: (np.clip(a, -1, 1) * 32767).astype(np.int16)
rows = [json.loads(l) for l in open(corpus)]
train = [r for r in rows if not r['test']][part::parts]
os.makedirs(out, exist_ok=True)
t0 = time.time(); audio_s = 0.0
for n in range(0, len(train), 500):
    batch = train[n:n + 500]
    A, D, F, E = [], [], [], []
    for r in batch:
        a, d, f, e = speak(r['phonemes'], r['voice'])
        A.append(pcm(a)); D.append(d.astype(np.int16)); F.append(f.astype(np.float16)); E.append(e.astype(np.float16))
        audio_s += len(a) / 24000
    off = lambda xs: np.cumsum([0] + [len(x) for x in xs]).astype(np.int64)
    np.savez(f'{out}/shard_{part}_{n // 500:03d}.npz', ids=np.array([r['id'] for r in batch]), voices=np.array([r['voice'] for r in batch]),
             langs=np.array([r['lang'] for r in batch]), phonemes=np.array([r['phonemes'] for r in batch]),
             audio=np.concatenate(A), audio_off=off(A), dur=np.concatenate(D), dur_off=off(D),
             f0=np.concatenate(F), energy=np.concatenate(E), curve_off=off(F))
    el = time.time() - t0
    print(f'gpu {part}: {n + len(batch)}/{len(train)} sentences, {audio_s / 3600:.2f} h audio, {el / 60:.1f} min, RTF {el / audio_s:.3f}', file=sys.stderr, flush=True)
if part == 0:
    os.makedirs(f'{out}/test', exist_ok=True)
    for r in (r for r in rows if r['test']):
        with wave.open(f"{out}/test/{r['id']}.wav", 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm(speak(r['phonemes'], r['voice'])[0]).tobytes())
    print('test set written', file=sys.stderr, flush=True)
'''

def log(*a): print(*a, file=sys.stderr, flush=True)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True)

sh(f'{sys.executable} -m pip install -q --no-deps --ignore-requires-python kokoro==0.9.4 misaki==0.9.4 loguru')
log(sh(f'{sys.executable} -m pip install -q phonemizer espeakng-loader').stderr[-300:])
# Japanese and Chinese need their own G2P; a language whose G2P will not install is skipped, not fatal.
sh(f'{sys.executable} -m pip install -q pyopenjtalk-plus fugashi unidic-lite jaconv mojimoji addict')
sh(f'{sys.executable} -m pip install -q jieba pypinyin cn2an ordered-set')
import types
sys.modules['misaki.en'] = types.ModuleType('misaki.en'); sys.modules['misaki.en'].MToken = object
from huggingface_hub import list_repo_files

def g2p_for(code, espeak_code):
    if code == 'j':
        from misaki import ja; g = ja.JAG2P()
    elif code == 'z':
        from misaki import zh; g = zh.ZHG2P()
    else:
        from misaki import espeak; g = espeak.EspeakG2P(language=espeak_code)
    return lambda text: g(text)[0]

def sentences(tato, lo, hi):
    url = f'https://downloads.tatoeba.org/exports/per_language/{tato}/{tato}_sentences.tsv.bz2'
    raw = bz2.decompress(urllib.request.urlopen(url, timeout=120).read()).decode('utf-8')
    seen, out = set(), []
    for line in raw.splitlines():
        parts = line.split('\t')
        if len(parts) < 3: continue
        t = parts[2].strip()
        if lo <= len(t) <= hi and t not in seen:
            seen.add(t); out.append(t)
    return out

voices = sorted(f[len('voices/'):-3] for f in list_repo_files('hexgrad/Kokoro-82M') if f.startswith('voices/') and f.endswith('.pt'))
rng = random.Random(20261201)
rows, counts = [], collections.Counter()
for code, (tato, espeak_code, (lo, hi)) in LANGS.items():
    vs = [v for v in voices if v.startswith(VOICE_PREFIX.get(code, code))]
    try:
        g2p = g2p_for(code, espeak_code)
        texts = sentences(tato, lo, hi)
    except Exception as e:
        log(f'{code}: skipped ({type(e).__name__}: {e})'); continue
    rng.shuffle(texts)
    n = 0
    for t in texts:
        if n >= PER_LANG + TEST_PER_LANG: break
        try:
            ps = g2p(t)
        except Exception:
            continue
        if not ps or len(ps) > 500 or len(ps) < 5: continue
        rows.append({'id': f'{code}{n:05d}', 'lang': code, 'text': t, 'phonemes': ps, 'voice': vs[n % len(vs)], 'test': n < TEST_PER_LANG})
        n += 1
    counts[code] = n
    log(f'{code}: {n} sentences from {len(texts)} on Tatoeba, voices {vs}; e.g. {rows[-1]["text"]} → {rows[-1]["phonemes"]}')

os.makedirs(OUT, exist_ok=True)
corpus = f'{OUT}/corpus.jsonl'
with open(corpus, 'w', encoding='utf-8') as f:
    for r in rows: f.write(json.dumps(r, ensure_ascii=False) + '\n')
with open(f'{OUT}/test.jsonl', 'w', encoding='utf-8') as f:
    for r in rows:
        if r['test']: f.write(json.dumps(r, ensure_ascii=False) + '\n')
open('/kaggle/working/worker.py', 'w').write(WORKER)
gpus = int(sh('nvidia-smi -L | wc -l').stdout.strip() or 1)
log(f'{len(rows)} sentences in {len(counts)} languages; {gpus} GPUs')
procs = [subprocess.Popen([sys.executable, '/kaggle/working/worker.py', str(g), str(gpus), corpus, OUT],
                         env={**os.environ, 'CUDA_VISIBLE_DEVICES': str(g)}) for g in range(gpus)]
codes = [p.wait() for p in procs]
os.remove('/kaggle/working/worker.py')
shards = sorted(glob.glob(f'{OUT}/shard_*.npz'))
log(f'done: exit codes {codes}, {len(shards)} shards, {sum(os.path.getsize(s) for s in shards) / 1e9:.2f} GB, {len(glob.glob(OUT + "/test/*.wav"))} test files, per language {dict(counts)}')
