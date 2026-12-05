"""
Text to Kokoro's phonemes for every language Cadence speaks besides English,
as one small network the browser runs in a single pass.

Kokoro was trained on the phonemes its own pipeline makes (misaki: eSpeak NG
for Spanish, French, Hindi, Italian, Portuguese and, here, Urdu; misaki's own
G2P for Japanese and Chinese). Those tools are not shipped: they are run here
to make training pairs, and the network learns to give the same output.

  data     Tatoeba sentences (CC BY 2.0 FR), and Wikipedia (CC BY-SA) for Hindi
           and Urdu, whose Tatoeba sets are small. Each sentence is split at
           punctuation, as the app splits it, and every span phonemised.
  network  characters + a language token → Transformer encoder → each
           character's state repeated UP times → two more layers → CTC over
           Kokoro's symbols. One pass, no decoding loop.
  checks   phoneme error rate per language on held-out spans, and examples.

Writes g2p-intl.onnx and g2p-intl.json (alphabet, languages, symbols) to
/kaggle/working, and the data it made (pairs.jsonl.gz) for later runs.
"""
import bz2, collections, glob, gzip, io, json, math, os, random, re, subprocess, sys, time, types, urllib.request
from concurrent.futures import ProcessPoolExecutor

OUT = '/kaggle/working'
HOURS = float(os.environ.get('G2P_HOURS', '1.5'))
PER_LANG = 120_000          # spans per language, at most
MAX_IN = 96                 # characters per span
UP = 6                      # output slots per input character
t_start = time.time()
def log(*a): print(f'[{(time.time() - t_start) / 60:6.1f} min]', *a, file=sys.stderr, flush=True)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True)

LANGS = {  # Kokoro's code: (Tatoeba, misaki/eSpeak, Wikipedia config or None)
    'e': ('spa', 'es', None), 'f': ('fra', 'fr-fr', None), 'h': ('hin', 'hi', '20231101.hi'), 'i': ('ita', 'it', None),
    'p': ('por', 'pt-br', None), 'j': ('jpn', 'ja', None), 'z': ('cmn', 'zh', None), 'u': ('urd', 'ur', '20231101.ur'),
}
# What the app treats as punctuation: spans between these are phonemised; the marks are kept as Kokoro reads them.
PUNCT = re.compile(r'[;:,.!?¡¿—…"«»“”(){}\[\]。、，！？：；「」『』（）·।॥۔،؛؟]+')

# ─── Data ───────────────────────────────────────────────────────────────────
def setup():
    sh(f'{sys.executable} -m pip install -q --no-deps --ignore-requires-python misaki==0.9.4')
    sh(f'{sys.executable} -m pip install -q phonemizer espeakng-loader pyarrow')
    sh(f'{sys.executable} -m pip install -q pyopenjtalk-plus fugashi unidic-lite jaconv mojimoji addict')
    sh(f'{sys.executable} -m pip install -q jieba pypinyin cn2an ordered-set')

G2P = {}
def g2p(code):
    if code not in G2P:
        sys.modules.setdefault('misaki.en', types.ModuleType('misaki.en')); sys.modules['misaki.en'].MToken = object
        if code == 'j':
            from misaki import ja; g = ja.JAG2P()
        elif code == 'z':
            from misaki import zh; g = zh.ZHG2P()
        else:
            from misaki import espeak; g = espeak.EspeakG2P(language=LANGS[code][1])
        G2P[code] = g
    return G2P[code]

def phonemise(job):
    code, spans = job
    out = []
    for s in spans:
        try:
            ps = g2p(code)(s)[0]
        except Exception:
            continue
        ps = PUNCT.sub(' ', ps or '').strip()
        if ps and len(ps) <= MAX_IN * UP - 8:
            out.append((code, s, ps))
    return out

def run_all(jobs):
    """Phonemise every job over a pool of workers. Some text crashes a worker
    outright (the first run lost the whole pool to one): a job whose worker
    died is run again, and after that in halves, until the span that kills
    it is found and left out."""
    from concurrent.futures import as_completed
    from concurrent.futures.process import BrokenProcessPool
    pairs, tries, pending, dropped = [], collections.Counter(), list(jobs), 0
    while pending:
        failed = []
        with ProcessPoolExecutor(min(4, os.cpu_count())) as ex:
            futures = {ex.submit(phonemise, j): j for j in pending}
            for f in as_completed(futures):
                try:
                    pairs += f.result()
                except (BrokenProcessPool, Exception):
                    failed.append(futures[f])
        pending = []
        for code, spans in failed:
            key = (code, spans[0], len(spans))
            tries[key] += 1
            if tries[key] == 1: pending.append((code, spans))
            elif len(spans) > 1: pending += [(code, spans[: len(spans) // 2]), (code, spans[len(spans) // 2:])]
            else: dropped += 1
        if pending: log(f'{len(pending)} jobs again after a worker stopped; {len(pairs)} pairs so far')
    log(f'{dropped} spans left out for crashing the phonemiser')
    return pairs

def tatoeba(tato):
    url = f'https://downloads.tatoeba.org/exports/per_language/{tato}/{tato}_sentences.tsv.bz2'
    raw = bz2.decompress(urllib.request.urlopen(url, timeout=300).read()).decode('utf-8')
    return [p[2].strip() for p in (l.split('\t') for l in raw.splitlines()) if len(p) >= 3]

def wikipedia(config):
    from huggingface_hub import HfApi, hf_hub_download
    import pyarrow.parquet as pq
    files = [f for f in HfApi().list_repo_files('wikimedia/wikipedia', repo_type='dataset') if f.startswith(config + '/')]
    out = []
    for f in files[:2]:
        t = pq.read_table(hf_hub_download('wikimedia/wikipedia', f, repo_type='dataset'), columns=['text'])
        for doc in t.column('text').to_pylist():
            out.extend(x.strip() for x in re.split(r'[\n।۔]+', doc) if 15 <= len(x.strip()) <= 300)
            if len(out) > 400_000: return out
    return out

def spans_of(sentences):
    seen, out = set(), []
    for s in sentences:
        for part in PUNCT.split(s):
            part = re.sub(r'\s+', ' ', part).strip()
            # Digits are spoken by the app's own number rules before this network sees the text.
            if not part or re.search(r'\d', part) or len(part) > MAX_IN or part in seen: continue
            seen.add(part); out.append(part)
    return out

def make_data():
    setup()
    rng = random.Random(7)
    jobs = []
    for code, (tato, _, wiki) in LANGS.items():
        try:
            sents = tatoeba(tato)
            if wiki: sents += wikipedia(wiki)
        except Exception as e:
            log(f'{code}: no text ({type(e).__name__}: {e})'); continue
        spans = spans_of(sents); rng.shuffle(spans); spans = spans[:PER_LANG]
        log(f'{code}: {len(sents)} sentences → {len(spans)} spans')
        jobs += [(code, spans[i:i + 1000]) for i in range(0, len(spans), 1000)]
    pairs = run_all(jobs)
    counts = collections.Counter(c for c, _, _ in pairs)
    log(f'phonemised: {dict(counts)}')
    for code in counts:
        ex_ = next(p for p in pairs if p[0] == code)
        log(f'  {code}: {ex_[1]} → {ex_[2]}')
    with gzip.open(f'{OUT}/pairs.jsonl.gz', 'wt', encoding='utf-8') as f:
        for p in pairs: f.write(json.dumps(p, ensure_ascii=False) + '\n')
    return pairs

prev = glob.glob('/kaggle/input/**/pairs.jsonl.gz', recursive=True)
if prev:
    pairs = [tuple(json.loads(l)) for l in gzip.open(prev[0], 'rt', encoding='utf-8')]
    sh(f'cp {prev[0]} {OUT}/pairs.jsonl.gz')
    log(f'{len(pairs)} pairs from an earlier run')
else:
    pairs = make_data()

# ─── Vocabularies ───────────────────────────────────────────────────────────
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from huggingface_hub import hf_hub_download
# The fused inference path of PyTorch's Transformer layers cannot be exported to ONNX.
torch.backends.mha.set_fastpath_enabled(False)
symbols = json.load(open(hf_hub_download('hexgrad/Kokoro-82M', 'config.json')))['vocab']   # Kokoro's own: symbol → id
out_syms = sorted(symbols, key=lambda s: symbols[s])
out_id = {s: i + 1 for i, s in enumerate(out_syms)}                                        # 0 is CTC's blank
char_count = collections.Counter(ch for _, s, _ in pairs for ch in s)
alphabet = ['<pad>', '<unk>'] + [f'<{c}>' for c in LANGS] + sorted(ch for ch, n in char_count.items() if n >= 3)
in_id = {ch: i for i, ch in enumerate(alphabet)}
def encode_in(code, s): return [in_id[f'<{code}>']] + [in_id.get(ch, 1) for ch in s]
def encode_out(ps): return [out_id[ch] for ch in ps if ch in out_id]
data = [(code, encode_in(code, s), encode_out(ps), s, ps) for code, s, ps in pairs]
data = [d for d in data if 0 < len(d[2]) <= len(d[1]) * UP]
rng = random.Random(1)
rng.shuffle(data)
by_lang = collections.defaultdict(list)
for d in data: by_lang[d[0]].append(d)
held = {c: v[:300] for c, v in by_lang.items()}
train = [d for c, v in by_lang.items() for d in v[300:]]
log(f'alphabet {len(alphabet)}, symbols {len(out_syms)}, train {len(train)}, held out {sum(len(v) for v in held.values())}')

# ─── Network ────────────────────────────────────────────────────────────────
class G2P(nn.Module):
    def __init__(self, n_in, n_out, d=256, enc=6, dec=2, heads=4, up=UP, max_len=MAX_IN + 2):
        super().__init__()
        self.up = up
        self.emb = nn.Embedding(n_in, d)
        self.pos = nn.Parameter(torch.randn(max_len, d) * 0.02)
        self.sub = nn.Parameter(torch.randn(up, d) * 0.02)
        layer = lambda: nn.TransformerEncoderLayer(d, heads, d * 4, 0.1, batch_first=True, norm_first=True, activation='gelu')
        self.enc = nn.ModuleList(layer() for _ in range(enc))
        self.dec = nn.ModuleList(layer() for _ in range(dec))
        self.norm = nn.LayerNorm(d)
        self.head = nn.Linear(d, n_out + 1)
    def forward(self, x, mask=None):  # x [B, T] → log-probabilities [B, T × up, symbols + 1]
        h = self.emb(x) + self.pos[: x.shape[1]]
        for l in self.enc: h = l(h, src_key_padding_mask=mask)
        B, T, D = h.shape
        h = (h[:, :, None, :] + self.sub[None, None]).reshape(B, T * self.up, D)
        m = None if mask is None else mask.repeat_interleave(self.up, dim=1)
        for l in self.dec: h = l(h, src_key_padding_mask=m)
        return self.head(self.norm(h)).log_softmax(-1)

dev = 'cuda'
net = G2P(len(alphabet), len(out_syms)).to(dev)
log(f'network: {sum(p.numel() for p in net.parameters()) / 1e6:.1f} M parameters')

def batch(items):
    T = max(len(d[1]) for d in items)
    x = torch.zeros(len(items), T, dtype=torch.long)
    for i, d in enumerate(items): x[i, : len(d[1])] = torch.tensor(d[1])
    y = torch.cat([torch.tensor(d[2]) for d in items])
    return x.to(dev), (x == 0).to(dev), torch.tensor([len(d[1]) * UP for d in items]), torch.tensor([len(d[2]) for d in items]), y

def decode(lp):  # greedy CTC
    best = lp.argmax(-1).tolist(); out, prev = [], 0
    for k in best:
        if k != prev and k != 0: out.append(out_syms[k - 1])
        prev = k
    return ''.join(out)

def edit(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[len(b)]

@torch.no_grad()
def evaluate(show=0):
    net.eval(); res = {}
    for code, items in held.items():
        errs = chars = 0
        for i in range(0, len(items), 64):
            chunk = items[i:i + 64]
            x, mask, _, _, _ = batch(chunk)
            lp = net(x, mask)
            for k, d in enumerate(chunk):
                got = decode(lp[k, : len(d[1]) * UP])
                want = ''.join(ch for ch in d[4] if ch in out_id)
                errs += edit(got, want); chars += len(want)
                if show and k < show and i == 0: log(f'    {code} {d[3]}\n         want {want}\n         got  {got}')
        res[code] = errs / max(1, chars)
    net.train(); return res

# ─── Training ───────────────────────────────────────────────────────────────
opt = torch.optim.AdamW(net.parameters(), 1e-3, betas=(0.9, 0.98), weight_decay=0.01)
scaler = torch.amp.GradScaler('cuda')
ctc = nn.CTCLoss(blank=0, zero_infinity=True)
train.sort(key=lambda d: len(d[1]))
buckets = [train[i:i + 96] for i in range(0, len(train), 96)]
steps_guess = int(HOURS * 3600 * 9)
step = 0
while time.time() - t_start < HOURS * 3600:
    rng.shuffle(buckets)
    for items in buckets:
        lr = 1e-3 * min(1, (step + 1) / 2000) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * min(1, step / steps_guess))))
        for g in opt.param_groups: g['lr'] = lr
        x, mask, il, ol, y = batch(items)
        with torch.autocast('cuda', dtype=torch.float16):
            lp = net(x, mask)
        loss = ctc(lp.float().transpose(0, 1), y, il, ol)
        opt.zero_grad(set_to_none=True); scaler.scale(loss).backward()
        scaler.unscale_(opt); nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        scaler.step(opt); scaler.update(); step += 1
        if step % 1000 == 0: log(f'step {step}: CTC {loss.item():.3f} · lr {lr:.2e}')
        if step % 5000 == 0: log('phoneme error rate: ' + ', '.join(f'{c} {v * 100:.1f}%' for c, v in evaluate().items()))
        if time.time() - t_start > HOURS * 3600: break

per = evaluate(show=3)
log('final phoneme error rate: ' + ', '.join(f'{c} {v * 100:.2f}%' for c, v in per.items()))

# ─── Export ─────────────────────────────────────────────────────────────────
net.eval().float()
x = torch.tensor([encode_in('e', 'hola mundo')], dtype=torch.long, device=dev)
torch.onnx.export(net, (x,), f'{OUT}/g2p-intl.onnx', dynamo=False, opset_version=17, input_names=['chars'], output_names=['logprobs'],
                  dynamic_axes={'chars': {0: 'batch', 1: 'length'}, 'logprobs': {0: 'batch', 1: 'slots'}})
json.dump({'alphabet': alphabet, 'languages': list(LANGS), 'symbols': out_syms, 'up': UP, 'maxChars': MAX_IN,
           'phonemeErrorRate': per, 'steps': step}, open(f'{OUT}/g2p-intl.json', 'w', encoding='utf-8'), ensure_ascii=False)
log(f'exported: {os.path.getsize(f"{OUT}/g2p-intl.onnx") / 1e6:.1f} MB; done')
