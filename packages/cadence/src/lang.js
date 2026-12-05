/**
 * Languages besides English, for HD: what each is called, how its numbers
 * are said, and text to Kokoro's phonemes through Cadence's multilingual G2P
 * (tools/g2p/kaggle/intl), a small network that learned the phonemes Kokoro's
 * own pipeline makes for each language.
 *
 * English keeps its own front end (g2p.js). Urdu has no Kokoro voices of its
 * own: spoken Urdu and Hindi are one language in sound, so Urdu is read by
 * the Hindi voices, from Urdu script.
 */

import { kokoroPhonemes } from './g2p.js';

/** @typedef {'a' | 'b' | 'e' | 'f' | 'h' | 'i' | 'p' | 'j' | 'z' | 'u'} Lang */

/** Every language HD speaks: Kokoro's code → name, its own name, writing direction, preview line. */
export const LANGUAGES = /** @type {const} */ ({
  a: { name: 'English', native: 'English (US)', dir: 'ltr', preview: 'Hi! This is how I sound, made entirely on your own machine.' },
  b: { name: 'English', native: 'English (UK)', dir: 'ltr', preview: 'Hi! This is how I sound, made entirely on your own machine.' },
  e: { name: 'Spanish', native: 'Español', dir: 'ltr', preview: '¡Hola! Así es como sueno, creado por completo en tu propio equipo.' },
  f: { name: 'French', native: 'Français', dir: 'ltr', preview: 'Bonjour ! Voici ma voix, créée entièrement sur votre propre appareil.' },
  h: { name: 'Hindi', native: 'हिन्दी', dir: 'ltr', preview: 'नमस्ते! मेरी आवाज़ ऐसी है, पूरी तरह आपके अपने कंप्यूटर पर बनी।' },
  i: { name: 'Italian', native: 'Italiano', dir: 'ltr', preview: 'Ciao! Ecco come suono, creato interamente sul tuo dispositivo.' },
  p: { name: 'Portuguese', native: 'Português (BR)', dir: 'ltr', preview: 'Olá! É assim que eu soo, criado inteiramente no seu próprio aparelho.' },
  j: { name: 'Japanese', native: '日本語', dir: 'ltr', preview: 'こんにちは！これが私の声です。すべてあなたのパソコンの中で作られています。' },
  z: { name: 'Chinese', native: '中文 (普通话)', dir: 'ltr', preview: '你好！这就是我的声音，完全在你自己的电脑上生成。' },
  u: { name: 'Urdu', native: 'اردو', dir: 'rtl', preview: 'السلام علیکم! میری آواز ایسی ہے، مکمل طور پر آپ کے اپنے کمپیوٹر پر بنی۔' },
});

// ─── Numbers ────────────────────────────────────────────────────────────────

const ES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const ES_TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const ES_HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
/** @param {number} n */
function es(n) {
  if (n < 30) return ES[n];
  if (n < 100) return ES_TENS[Math.floor(n / 10)] + (n % 10 ? ` y ${ES[n % 10]}` : '');
  if (n === 100) return 'cien';
  if (n < 1000) return ES_HUNDREDS[Math.floor(n / 100)] + (n % 100 ? ` ${es(n % 100)}` : '');
  if (n < 1e6) { const t = Math.floor(n / 1000); return (t === 1 ? 'mil' : `${es(t).replace(/uno$/, 'ún')} mil`) + (n % 1000 ? ` ${es(n % 1000)}` : ''); }
  const m = Math.floor(n / 1e6);
  return (m === 1 ? 'un millón' : `${es(m).replace(/uno$/, 'ún')} millones`) + (n % 1e6 ? ` ${es(n % 1e6)}` : '');
}

const IT = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici',
  'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
const IT_TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
/** @param {number} n */
function it(n) {
  if (n < 20) return IT[n];
  if (n < 100) { const t = IT_TENS[Math.floor(n / 10)]; const u = n % 10; return u ? (u === 1 || u === 8 ? t.slice(0, -1) : t) + (u === 3 ? 'tré' : IT[u]) : t; }
  if (n < 1000) { const h = Math.floor(n / 100); return (h === 1 ? 'cento' : `${IT[h]}cento`) + (n % 100 ? it(n % 100) : ''); }
  if (n < 1e6) { const t = Math.floor(n / 1000); return (t === 1 ? 'mille' : `${it(t)}mila`) + (n % 1000 ? it(n % 1000) : ''); }
  const m = Math.floor(n / 1e6);
  return (m === 1 ? 'un milione' : `${it(m)} milioni`) + (n % 1e6 ? ` ${it(n % 1e6)}` : '');
}

const PT = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze',
  'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const PT_TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const PT_HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
/** @param {number} n */
function pt(n) {
  if (n < 20) return PT[n];
  if (n < 100) return PT_TENS[Math.floor(n / 10)] + (n % 10 ? ` e ${PT[n % 10]}` : '');
  if (n === 100) return 'cem';
  if (n < 1000) return PT_HUNDREDS[Math.floor(n / 100)] + (n % 100 ? ` e ${pt(n % 100)}` : '');
  if (n < 1e6) { const t = Math.floor(n / 1000); const r = n % 1000; return (t === 1 ? 'mil' : `${pt(t)} mil`) + (r ? (r < 100 || r % 100 === 0 ? ` e ${pt(r)}` : ` ${pt(r)}`) : ''); }
  const m = Math.floor(n / 1e6);
  return (m === 1 ? 'um milhão' : `${pt(m)} milhões`) + (n % 1e6 ? ` ${pt(n % 1e6)}` : '');
}

const FR = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const FR_TENS = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
/** @param {number} n */
function fr(n) {
  if (n <= 16) return FR[n];
  if (n < 20) return `dix-${FR[n - 10]}`;
  if (n < 70) { const t = Math.floor(n / 10); const u = n % 10; return FR_TENS[t] + (u === 1 ? '-et-un' : u ? `-${FR[u]}` : ''); }
  if (n < 80) return n === 71 ? 'soixante-et-onze' : `soixante-${fr(n - 60)}`;
  if (n < 100) return n === 80 ? 'quatre-vingts' : `quatre-vingt-${fr(n - 80)}`;
  if (n < 1000) { const h = Math.floor(n / 100); const r = n % 100; return (h === 1 ? 'cent' : `${FR[h]} cent${r ? '' : 's'}`) + (r ? ` ${fr(r)}` : ''); }
  // Before mille, cent and vingt lose their plural s: cinq cent mille.
  if (n < 1e6) { const t = Math.floor(n / 1000); return (t === 1 ? 'mille' : `${fr(t).replace(/(cent|vingt)s$/, '$1')} mille`) + (n % 1000 ? ` ${fr(n % 1000)}` : ''); }
  const m = Math.floor(n / 1e6);
  return `${fr(m)} million${m > 1 ? 's' : ''}` + (n % 1e6 ? ` ${fr(n % 1e6)}` : '');
}

/** Hindi and Urdu share their spoken numbers; one to ninety-nine are each a word of their own. */
const HI = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस '
  + 'सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस '
  + 'सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ '
  + 'उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी '
  + 'अट्ठासी नवासी नब्बे इक्यानबे बानबे तिरानबे चौरानबे पचानबे छियानबे सत्तानबे अट्ठानबे निन्यानबे').split(' ');
/** Indian grouping: hundreds, thousands, lakhs, crores. @param {number} n */
function hi(n) {
  if (n < 100) return HI[n];
  for (const [size, word] of /** @type {const} */ ([[1e7, 'करोड़'], [1e5, 'लाख'], [1e3, 'हज़ार'], [100, 'सौ']])) {
    if (n >= size) return `${hi(Math.floor(n / size))} ${word}` + (n % size ? ` ${hi(n % size)}` : '');
  }
  return HI[n];
}

const CJK_DIGITS = '零一二三四五六七八九';
/** Chinese and Japanese numerals, by tens of thousands. @param {number} n @param {'z' | 'j'} lang */
function cjk(n, lang) {
  if (n === 0) return CJK_DIGITS[0];
  /** @param {number} m  below 10,000 @param {boolean} lead  the number's first group */
  const small = (m, lead) => {
    let s = '';
    let zero = false;
    for (const [size, mark] of /** @type {const} */ ([[1000, '千'], [100, '百'], [10, '十'], [1, '']])) {
      const d = Math.floor(m / size) % 10;
      if (d === 0) { zero = s !== ''; continue; }
      if (zero && lang === 'z') s += '零';
      zero = false;
      // Japanese says 十, 百, 千 without 一; Chinese only a leading 十 (十五, but 一百一十).
      const one = d === 1 && size > 1 && (lang === 'j' || (size === 10 && s === '' && lead));
      s += (one ? '' : CJK_DIGITS[d]) + mark;
    }
    return s;
  };
  const parts = [];
  for (const [size, mark] of /** @type {const} */ ([[1e8, lang === 'z' ? '亿' : '億'], [1e4, lang === 'z' ? '万' : '万'], [1, '']])) {
    const chunk = Math.floor(n / size) % 1e4;
    if (chunk) parts.push(small(chunk, parts.length === 0) + mark);
    else if (parts.length && lang === 'z' && n % size) parts.push('零');
  }
  return parts.join('').replace(/零+/g, '零').replace(/零$/, '');
}

/** A whole number in words, in a language. @param {number} n @param {Lang} lang */
export function numberIn(n, lang) {
  switch (lang) {
    case 'e': return es(n);
    case 'i': return it(n);
    case 'p': return pt(n);
    case 'f': return fr(n);
    case 'h': case 'u': return hi(n);
    case 'j': case 'z': return cjk(n, lang);
    default: return String(n);
  }
}

/** The word for a decimal point and for per cent, by language. */
const POINT = { e: 'coma', i: 'virgola', p: 'vírgula', f: 'virgule', h: 'दशमलव', u: 'दशमलव', j: '点', z: '点' };
const PERCENT = { e: 'por ciento', i: 'per cento', p: 'por cento', f: 'pour cent', h: 'प्रतिशत', u: 'प्रतिशत', j: 'パーセント', z: '百分之' };

/**
 * Written text to speakable words, for a language other than English:
 * native digits to ASCII, then numbers (with thousands separators and
 * decimals) and per cent to words. Idempotent, as g2p.js's `normalize` is.
 *
 * @param {string} text @param {Lang} lang
 */
export function normalizeIn(text, lang) {
  let s = text
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));
  const point = POINT[/** @type {keyof typeof POINT} */ (lang)] ?? 'point';
  // European languages write 1.250,5; the others 1,250.5.
  const euro = 'eifp'.includes(lang);
  const sep = euro ? '.' : ',';
  const dec = euro ? ',' : '.';
  // Hindi and Urdu also group in lakhs: 1,25,000.
  const indian = lang === 'h' || lang === 'u' ? '\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d+)?|' : '';
  const num = new RegExp(`${indian}\\d{1,3}(?:\\${sep}\\d{3})+(?:\\${dec}\\d+)?|\\d+(?:\\${dec}\\d+)?`, 'g');
  /** @param {string} w */
  const say = (w) => {
    const [whole, frac] = w.split(dec);
    const n = Number(whole.split(sep).join(''));
    if (!Number.isSafeInteger(n)) return w;
    const words = numberIn(n, lang);
    if (!frac) return words;
    const digits = [...frac].map((d) => numberIn(Number(d), lang)).join(lang === 'j' || lang === 'z' ? '' : ' ');
    return lang === 'j' || lang === 'z' ? `${words}${point}${digits}` : `${words} ${point} ${digits}`;
  };
  if (lang === 'z') s = s.replace(new RegExp(`(${num.source})\\s?%`, 'g'), (_, n) => `${PERCENT.z}${say(n)}`);
  else s = s.replace(new RegExp(`(${num.source})\\s?%`, 'g'), (_, n) => `${n} ${PERCENT[/** @type {keyof typeof PERCENT} */ (lang)] ?? 'percent'}`);
  // Chinese years are read digit by digit: 2026年 → 二〇二六年.
  if (lang === 'z') s = s.replace(/(\d{4})年/g, (_, y) => `${[...y].map((d) => (d === '0' ? '〇' : CJK_DIGITS[+d])).join('')}年`);
  return s.replace(num, say);
}

// ─── Text to phonemes ───────────────────────────────────────────────────────

/** Punctuation Kokoro reads as prosody, in every script, and what it is in Kokoro's symbols. */
const MARKS = { '।': '.', '॥': '.', '۔': '.', '،': ',', '؛': ';', '؟': '?', '。': '.', '，': ',', '、': ',', '！': '!', '？': '?', '：': ':', '；': ';',
  '「': '"', '」': '"', '『': '"', '』': '"', '（': '(', '）': ')', '·': ' ' };
const PUNCT = /([;:,.!?¡¿—…"«»“”(){}[\]。、，！？：；「」『』（）·।॥۔،؛؟]+)/;

/** Which G2P a word belongs to, by its script: a Latin word in Hindi text is English; Devanagari in Urdu text is Hindi. @param {string} w @param {Lang} lang */
function scriptOf(w, lang) {
  if (/[ऀ-ॿ]/.test(w)) return 'h';
  if (/[؀-ۿ]/.test(w)) return 'u';
  if (/[A-Za-z]/.test(w) && 'hujz'.includes(lang)) return 'a';
  return lang;
}

/**
 * The multilingual G2P on a given ONNX Runtime.
 *
 * @param {{ort: typeof import('onnxruntime-web'), model: Uint8Array, meta: {alphabet: string[], symbols: string[], up: number, maxChars: number},
 *   sessionOptions?: import('onnxruntime-web').InferenceSession.SessionOptions}} options
 */
export async function loadIntlG2P({ ort, model, meta, sessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } }) {
  const session = await ort.InferenceSession.create(model, sessionOptions);
  const index = new Map(meta.alphabet.map((c, i) => [c, i]));
  let turn = Promise.resolve();

  /** One span, at most maxChars long, to phonemes. @param {string} span @param {Lang} lang */
  const run = async (span, lang) => {
    const ids = [index.get(`<${lang}>`) ?? 1, ...[...span].map((c) => index.get(c) ?? 1)];
    const mine = turn.then(() => session.run({ chars: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]) }));
    turn = mine.then(() => {}, () => {});
    const out = (await mine).logprobs;
    const [, slots, classes] = out.dims;
    const lp = /** @type {Float32Array} */ (out.data);
    let s = '';
    let prev = 0;
    for (let t = 0; t < slots; t++) {
      let best = 0;
      for (let k = 1; k < classes; k++) if (lp[t * classes + k] > lp[t * classes + best]) best = k;
      if (best !== prev && best !== 0) s += meta.symbols[best - 1];
      prev = best;
    }
    return s;
  };

  /** A span of any length: cut between words (or characters, without spaces) to fit. @param {string} text @param {Lang} lang */
  const spanPhonemes = async (text, lang) => {
    const out = [];
    let rest = text.trim();
    while (rest) {
      let cut = rest.length;
      if (cut > meta.maxChars) {
        cut = rest.lastIndexOf(' ', meta.maxChars);
        if (cut <= 0) cut = meta.maxChars;
      }
      out.push(await run(rest.slice(0, cut).trim(), lang));
      rest = rest.slice(cut).trim();
    }
    return out.join(' ');
  };

  return {
    /**
     * Text in a language to the phoneme string Kokoro reads: numbers said in
     * that language, punctuation kept as Kokoro's marks, each run of words
     * phonemised by its own script's G2P.
     *
     * @param {string} text @param {Lang} lang
     */
    async phonemes(text, lang) {
      const parts = normalizeIn(text, lang).split(PUNCT);
      let out = '';
      for (const part of parts) {
        if (!part) continue;
        if (PUNCT.test(part)) {
          out += [...part].map((c) => MARKS[/** @type {keyof typeof MARKS} */ (c)] ?? c).join('');
          continue;
        }
        // Runs of words in one script each.
        const words = part.split(/\s+/).filter(Boolean);
        const runs = [];
        for (const w of words) {
          const s = scriptOf(w, lang);
          if (runs.length && runs.at(-1).s === s) runs.at(-1).text += ` ${w}`;
          else runs.push({ s, text: w });
        }
        for (const r of runs) {
          const ps = r.s === 'a' ? kokoroPhonemes(r.text, 'a') : await spanPhonemes(r.text, /** @type {Lang} */ (r.s));
          out += ` ${ps} `;
        }
      }
      return out.replace(/ +/g, ' ').replace(/ ([;:,.!?…])/g, '$1').trim();
    },
  };
}
