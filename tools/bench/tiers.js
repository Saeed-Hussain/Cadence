/**
 * Swift and HD-Fast in the real app on fewer cores, to stand in for smaller
 * machines on one: Chrome is pinned to some of this machine's logical CPUs
 * (children inherit the affinity) and told it has that many, so the engine
 * chooses its threads as it would there. Per-core speed is this machine's.
 *
 *   node tools/bench/tiers.js            TIERS=12:0xFFF,4:0xF,2:0x5  MODELS=swift,hd  QUERY=?threads=2
 *
 * A tier is logical CPUs : affinity mask. On a Ryzen 5 7430U, 0xF is two
 * cores with two threads each, 0x55 four cores, 0x5 two cores. Windows only.
 * Needs a built app (npm run build:web).
 */
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { CORPUS } = await import('./candidates.js');
const PORT = 3197;
const server = spawn(process.execPath, [ROOT + 'node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { cwd: ROOT + 'apps/web', stdio: 'ignore' });
process.on('exit', () => server.kill());
for (;;) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const voice = { swift: 's-2531', hd: 'af_heart' };
for (const model of (process.env.MODELS ?? 'swift,hd').split(',')) for (const tier of (process.env.TIERS ?? '12:0xFFF,4:0xF,2:0x5').split(',')) {
  const [cpus, mask] = tier.split(':');
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 0, userDataDir: ROOT + '.cache/chrome-profile', args: ['--no-sandbox'] });
  // Children inherit the browser's affinity: pin it before any page exists.
  execSync(`powershell -NoProfile -Command "(Get-Process -Id ${browser.process().pid}).ProcessorAffinity = ${Number(mask)}"`);
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((n) => { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => n }); Object.defineProperty(navigator, 'deviceMemory', { get: () => (n >= 8 ? 8 : 4) }); }, Number(cpus));
  await page.setBypassServiceWorker(true);
  await page.goto(`http://localhost:${PORT}/text-to-speech${process.env.QUERY ?? ''}`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => window.cadence, { timeout: 0 });
  await page.evaluate((m) => window.cadence.load(m), model);
  await new Promise((r) => setTimeout(r, 8000));
  const runs = [];
  for (let i = 0; i < 2; i++) runs.push(await page.evaluate(async (t, v) => (await window.cadence.synthesize({ text: t, voice: v })).stats, CORPUS.long, voice[model]));
  console.log(`${model.padEnd(5)} ${cpus.padStart(2)} CPUs  ` + runs.map((s) => `RTF ${s.rtf.toFixed(3)}, first audio ${Math.round(s.ttfaMs)} ms`).join('  |  ') + `  [${runs[0].backend}]`);
  await browser.close();
}
process.exit(0);
