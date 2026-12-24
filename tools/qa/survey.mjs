// Visual survey: plays the chapters as a visitor would see them and photographs each one at
// several moments of its length; at every photograph it also reads back what the scene hands to
// the bloom and counts the pixels that are not finite numbers (there must be none).
// It needs a build that keeps the debugging handle `window.upari`:
//   NODE_ENV=development npx vite build --mode development --outDir <dir>
//   node tools/qa/survey.mjs <dir> <out> [story:chapter ...] (none: every chapter; story alone: all of it)
// Env: W H DPR MOBILE (viewport), AT=0.12,0.4,0.7,0.95 (moments), SPEED=4 (times faster than life),
//      LANG_=it, NOW=2026-12-24T10:00:00Z (the clock of the page), VIEWS=300 (random views instead),
//      EXPLORE=1 (every entry of the exploration; 1/2 and 2/2 split it between two runs).
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const env = process.env, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [dir, out = 'shots/survey', ...which] = process.argv.slice(2);
const W = Number(env.W || 1600), H = Number(env.H || 1000), SPEED = Number(env.SPEED || 4), VIEWS = Number(env.VIEWS || 0);
const AT = (env.AT || '0.12,0.4,0.7,0.95').split(',').map(Number);
mkdirSync(out, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(dir, path.endsWith('/') ? `${path}index.html` : path);
  if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'upari-survey-'));
const port = 9700 + Math.floor(Math.random() * 4000);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--use-mock-keychain'], { stdio: 'ignore' });
let exited = false;
chrome.once('exit', () => { exited = true; });
async function close() {
  try {
    if (!exited) {
      const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const ws = new WebSocket(ver.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
      ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    }
  } catch { /* fall through to kill */ }
  for (let w = 0; !exited && w < 8000; w += 100) await sleep(100);
  if (!exited) { chrome.kill(); for (let w = 0; !exited && w < 3000; w += 100) await sleep(100); }
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  server.close();
}
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { void close().then(() => process.exit(1)); });

// The page's clocks run SPEED times faster; the date starts from NOW when it is given.
const fast = `(() => {
  const S = ${SPEED}, p0 = performance.now(), pn = performance.now.bind(performance), D = Date, base = ${env.NOW ? Date.parse(env.NOW) : 'D.now()'};
  performance.now = () => p0 + (pn() - p0) * S;
  const st = window.setTimeout; window.setTimeout = (f, ms = 0, ...a) => st(f, ms / S, ...a);
  const now = () => base + (pn() - p0) * S;
  window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } };
  try { localStorage.setItem('upari-sound', 'off'); localStorage.setItem('upari.lang', '${env.LANG_ || 'it'}'); } catch {}
})();`;
// What the bloom receives: the planet, then the station on top, drawn into a buffer of our own.
const probe = `window.__bad = () => {
  const g = upari.globe, [scene, station] = g.composer.passes, r = g.renderer;
  const rt = (window.__rt ??= g.composer.renderTarget1.clone());
  const size = g.composer.renderTarget1; if (rt.width !== size.width || rt.height !== size.height) rt.setSize(size.width, size.height);
  scene.render(r, null, rt, 0, false); station.render(r, null, rt, 0, false);
  const px = new Uint16Array(rt.width * rt.height * 4);
  r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px); r.setRenderTarget(null);
  let bad = 0; for (let i = 0; i < px.length; i++) if ((i & 3) !== 3 && (px[i] & 0x7c00) === 0x7c00) bad++;
  return bad;
};`;

let failed = 0;
try {
  let target;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not ready */ }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map(), logs = new Set();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.add(m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    if (m.method === 'Runtime.exceptionThrown') logs.add('EXC ' + m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description ?? ''));
  });
  const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
    writeFileSync(join(out, `${name}.jpg`), Buffer.from(r.result.data, 'base64'));
    const bad = await evaluate('__bad()');
    if (bad) { failed++; console.log(`NOT FINITE ${name}: ${bad} values`); }
  };
  await send('Runtime.enable'); await send('Page.enable'); await send('Animation.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: Number(env.DPR || 1), mobile: !!env.MOBILE });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: fast + probe });
  await send('Animation.setPlaybackRate', { playbackRate: SPEED });
  await send('Page.navigate', { url });
  for (let i = 0; i < 200; i++) { await sleep(150); if (await evaluate('document.body.classList.contains("ready")')) break; }
  // What each chapter needs to be the same every time: the sharp textures.
  for (let i = 0; i < 100 && !(await evaluate('(upari.globe.u.uNight.value.image?.width ?? 0) > 5000')); i++) await sleep(150);

  if (VIEWS) {
    const r = await evaluate(`(async () => {
      const g = upari.globe, found = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      upari.jump(0, 'pianeta'); await new Promise((r) => setTimeout(r, 4000)); upari.director.setPlaying(false);
      for (let i = 0; i < ${VIEWS}; i++) {
        const all = [...document.querySelectorAll('#stories button')].map((b) => b.dataset.story).flatMap((id) => upari.director.storyById(id).chapters);
        if (i % 5 === 0) { const c = all[Math.floor(rnd() * all.length)]; g.setLook({ ...c.look }); window.__look = c.id; for (let k = 0; k < 25; k++) g.tick(0.1); await new Promise((r) => setTimeout(r, 200)); }
        const v = { lon: rnd() * 360 - 180, lat: rnd() * 168 - 84, dist: Math.exp(Math.log(0.004) + rnd() * Math.log(6 / 0.004)), tilt: rnd() < 0.5 ? 0 : rnd() * 75, heading: rnd() * 360 };
        g.rig.cutTo(v); g.tick(0.05);
        const bad = __bad(); if (bad) found.push({ look: window.__look, bad, ...v });
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      return JSON.stringify(found);
    })()`);
    const found = JSON.parse(r); failed += found.length;
    console.log(`${VIEWS} random views, ${found.length} with pixels that are not finite`); if (found.length) console.log(JSON.stringify(found.slice(0, 10), null, 1));
  } else if (env.EXPLORE) {
    // Every entry of the free exploration, one picture each.
    await evaluate(`upari.jump(0, 'pianeta')`); await sleep(6000 / SPEED);
    await evaluate(`document.getElementById('layers-btn').click()`); await sleep(6000 / SPEED);
    const names = await evaluate(`[...document.querySelectorAll('#ex-layers button')].map((b) => b.textContent.trim())`);
    const [part, parts] = env.EXPLORE.includes('/') ? env.EXPLORE.split('/').map(Number) : [1, 1];
    for (const [i, name] of names.entries()) {
      if (i % parts !== part - 1) continue;
      await evaluate(`document.querySelectorAll('#ex-layers button')[${i}].click()`); await sleep(16000 / SPEED);
      await shot(`explore-${String(i + 1).padStart(2, '0')}`);
      console.log('done', i + 1, name);
    }
  } else {
    if (!which.length || which.includes('intro')) {
      for (const [k, s] of [1, 4, 10, 25].entries()) { await sleep((k ? s - [1, 4, 10, 25][k - 1] : s) * 1000 / SPEED); await shot(`0-intro-${k + 1}`); }
    }
    const stories = await evaluate(`[...document.querySelectorAll('#stories button')].map((b) => ({ id: b.dataset.story, chapters: upari.director.storyById(b.dataset.story).chapters.map((c) => ({ id: c.id, seconds: c.duration })) }))`);
    const list = stories.flatMap((s, si) => s.chapters.map((c, i) => ({ ...c, story: s.id, si, i })))
      .filter((c) => !which.length || which.includes(c.story) || which.includes(`${c.story}:${c.id}`) || which.includes(`${c.story}:${c.i}`));
    for (const c of list) {
      await evaluate(`upari.jump(${c.i}, '${c.story}')`);
      for (const [k, f] of AT.entries()) {
        for (let w = 0; w < 600; w++) {
          const s = await evaluate(`upari.director.index === ${c.i} && upari.director.story.id === '${c.story}' ? (upari.director.lineReady ? upari.director.elapsed : -1) : 1e9`);
          if (s >= f * c.seconds) break;
          await sleep(40);
        }
        await shot(`${c.si + 1}${c.story}-${String(c.i + 1).padStart(2, '0')}-${c.id}-${k + 1}`);
      }
      console.log('done', c.story, c.i, c.id);
    }
  }
  if (logs.size) console.log('console:\n' + [...logs].slice(0, 30).join('\n'));
  console.log(failed ? `FAILED: ${failed} frames with values that are not finite` : 'every frame finite');
  if (failed) process.exitCode = 2;
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await close();
}
