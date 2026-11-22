# Quality, measured

"Better" needs a number. Two of them, for every engine, on the same sentences:

- **Intelligibility.** Whisper large-v3 transcribes each file. Its word error rate
  (WER) against the text is measured after Whisper's English normalisation, so "$5"
  and "five dollars" agree. Lower is better. A misread word shows up here.
- **Naturalness.** UTMOS (utmos22_strong) predicts a listener's mean opinion score,
  from 1 to 5. Higher is better.

## Steps

1. `node tools/quality/render.js` reads 130 sentences with Swift, HD (Kokoro whole)
   and HD-Fast, each through Cadence's own front end as in the app:
   - 100 held out from HD-Fast's training;
   - 30 written to catch misreadings (`HARD`: numbers, dates, money,
     abbreviations, names, words read two ways).

   The output goes to `.cache/quality/upload/`.
2. Upload that folder as the private Kaggle dataset `cadence-quality-audio`:
   `python -m kaggle datasets create -p . -r zip`, run from inside the folder.
3. `python -m kaggle kernels push -p tools/quality/kaggle` runs `score.py` on one
   T4, in about 11 minutes. It writes `scores.csv` (one row per file, with what
   Whisper heard), `summary.json`, and each engine's worst-read sentences to the log.

## Results, 18 November 2026

All on a Ryzen 5 7430U, 12 threads, one sentence at a time.

| Engine | WER, held out | WER, hard | UTMOS (mean) | UTMOS, worst 10% | Real-time factor |
|---|---|---|---|---|---|
| Swift | 5.3% | 12.4% | 4.20 | 3.87 | 0.137 |
| HD (Kokoro whole) | 4.0% | 9.6% | **4.31** | **4.15** | 1.031 |
| HD-Fast | **3.9%** | 9.9% | 4.08 | 3.61 | **0.095** |

What it says:

- **HD-Fast reads as clearly as HD** (4.9% against 5.0% overall), at about 11×
  HD's speed.
- **HD-Fast is less natural than HD by UTMOS**: 0.23 lower on average and 0.54
  lower on its worst tenth. A blind A/B test of 20 pairs, loudness-matched,
  heard no difference. The measure is finer than one listener, so this is the
  gap to close.
- **Words read two ways are right in every engine**: read, wind, wound, lead,
  live, record.
- **Misreadings the front end causes, in every engine:**
  - money with a "k" ("$450k" is dropped);
  - money with decimals and "million" ("£3.5 million" is heard as "3 million");
  - phone numbers ("555-0142" becomes "555 to 142");
  - web addresses with a path ("cadence.ai/docs");
  - an ellipsis before a question mark ("me to...?" is heard as "META").
- **Swift only** reads Roman numerals as letters ("World War I, I").

## After the front-end fixes, 22 November 2026

Changes, all tested in `packages/cadence/test/g2p.test.js`:
- money with a scale letter or a decimal scale;
- phone numbers read digit by digit;
- web paths;
- Roman numerals: counted after War, Chapter and Part, ordinal after names;
- a bare hour with am/pm;
- a stranded preposition or helping verb said in full at a phrase end.

The phoneme error rate against eSpeak is 7.6% (it was 7.8%).

| Engine | WER, held out | WER, hard | UTMOS |
|---|---|---|---|
| Swift | 5.3% → 5.0% | 12.4% → **10.8%** | 4.20 → 4.22 |
| HD | 4.0% → 4.0% | 9.6% → **8.4%** | 4.31 → 4.31 |
| HD-Fast | 3.9% → 3.8% | 9.9% → **9.0%** | 4.08 → 4.07 |

Every misreading listed above is now heard as written. Scores of both runs are in
`output/quality/1-baseline/` and `output/quality/2-front-end-fixes/`.

Some errors are the scorer's, not the voice's: "-5°C" written against "minus 5
degrees Celsius" heard, Irish names, and dialect spellings ("partic'lar").
