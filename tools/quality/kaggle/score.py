"""
Cadence's quality, measured: every file tools/quality/render.js made, scored for

  intelligibility  Whisper large-v3's transcript against the text, as a word
                   error rate after Whisper's English normalisation (so "$5"
                   and "five dollars" agree)
  naturalness      UTMOS (utmos22_strong, SpeechMOS), a predicted mean opinion
                   score from 1 to 5

Runs on one T4. Reads the private dataset cadence-quality-audio; writes
scores.csv (one row per file), summary.json, and the worst-read sentences of
each engine to the log.
"""
import glob, json, os, subprocess, sys, time

subprocess.run(f'{sys.executable} -m pip install -q jiwer', shell=True, check=True)
import jiwer, numpy as np, torch, torchaudio
from transformers import pipeline, WhisperProcessor

OUT = '/kaggle/working'
t_start = time.time()
def log(*a): print(f'[{(time.time() - t_start) / 60:6.1f} min]', *a, file=sys.stderr, flush=True)

base = os.path.dirname(glob.glob('/kaggle/input/**/sentences.json', recursive=True)[0])
sentences = json.load(open(f'{base}/sentences.json'))
engines = [e for e in ('swift', 'hd', 'hdfast') if os.path.isdir(f'{base}/{e}')]
log(f'{len(sentences)} sentences × {engines}')

dev = 'cuda'
asr = pipeline('automatic-speech-recognition', model='openai/whisper-large-v3', torch_dtype=torch.float16, device=dev)
norm = WhisperProcessor.from_pretrained('openai/whisper-large-v3').tokenizer.normalize
mos = torch.hub.load('tarepan/SpeechMOS:v1.2.0', 'utmos22_strong', trust_repo=True).to(dev).eval()
log('models loaded')

def load16k(path):
    y, sr = torchaudio.load(path)
    return torchaudio.functional.resample(y.mean(0), sr, 16000)

rows = []
for e in engines:
    for s in sentences:
        y = load16k(f"{base}/{e}/{s['id']}.wav")
        hyp = asr({'raw': y.numpy(), 'sampling_rate': 16000}, generate_kwargs={'language': 'en', 'task': 'transcribe'})['text'].strip()
        ref_n, hyp_n = norm(s['text']), norm(hyp)
        m = jiwer.process_words(ref_n, hyp_n) if ref_n.strip() else None
        with torch.no_grad():
            score = float(mos(y[None].to(dev), 16000).item())
        rows.append({'engine': e, 'id': s['id'], 'set': s['set'], 'text': s['text'], 'heard': hyp,
                     'words': len(ref_n.split()), 'errors': (m.substitutions + m.deletions + m.insertions) if m else 0,
                     'utmos': score, 'seconds': len(y) / 16000})
    log(f'{e}: done')

import csv
with open(f'{OUT}/scores.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)

summary = {}
for e in engines:
    for part in ('held-out', 'hard', 'all'):
        rs = [r for r in rows if r['engine'] == e and (part == 'all' or r['set'] == part)]
        words = sum(r['words'] for r in rs); errs = sum(r['errors'] for r in rs)
        summary[f'{e}/{part}'] = {'wer': errs / max(1, words), 'utmos': float(np.mean([r['utmos'] for r in rs])),
                                  'utmos_low10': float(np.percentile([r['utmos'] for r in rs], 10)), 'sentences': len(rs)}
json.dump(summary, open(f'{OUT}/summary.json', 'w'), indent=1)

log('engine   set        WER     UTMOS  (10th percentile)')
for k, v in summary.items():
    e, part = k.split('/')
    log(f"{e:8s} {part:9s} {v['wer'] * 100:5.1f}%   {v['utmos']:.2f}   ({v['utmos_low10']:.2f})")
for e in engines:
    worst = sorted([r for r in rows if r['engine'] == e and r['errors']], key=lambda r: -r['errors'] / max(1, r['words']))[:12]
    log(f'--- {e}: worst-read sentences')
    for r in worst:
        log(f"  {r['id']} [{r['errors']}/{r['words']}] text:  {r['text']}")
        log(f"  {' ' * len(r['id'])}          heard: {r['heard']}")
log('done')
