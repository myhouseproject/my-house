// Persistent browser for hands-on agent testing (act → screenshot → look → decide), shared by the agent
// definitions in .claude/agents/. One Chrome stays open between calls, so a test can be driven step by step
// like a person would: real mouse, keyboard and file chooser; DOM only to locate things.
//
//   node docs/dev/agents/browser.mjs start [distDir] [port]     serve the build, launch Chrome, print the state file
//   node docs/dev/agents/browser.mjs do '<json action or array>'  run actions in the open page, print JSON results
//   node docs/dev/agents/browser.mjs stop
//
// Actions ({"a": name, ...}):
//   goto {url|hash}            click {x,y} | {text} | {selector} [button:'right', count:2]
//   move {x,y}                 drag {from:[x,y], to:[x,y], steps?}      wheel {x,y,dy}
//   type {text, delay?}        key {key}  (e.g. "Enter", "Escape", "Control+z", "Tab")
//   upload {path, click:{text|selector|x,y}}   (opens the file chooser by clicking, then accepts the file)
//   wait {ms}                  waitFor {text|selector, timeout?}
//   shot {name, full?}         → PNG in $MH_SHOTS (default /tmp/mh-shots), returns the path — READ IT to look
//   find {text}                → visible elements whose text/label contains it, with centre x,y
//   text {}                    → visible text of the page (trimmed), for reading panels and messages
//   eval {js}                  → result of a JS expression in the page (use sparingly; say when you did)
//   errors {}                  → page errors and console errors collected since start
//   viewport {width,height,mobile?}
// Env: PUPPETEER_CORE (default /tmp/pt/node_modules/puppeteer-core), CHROME (default /usr/bin/google-chrome),
//      MH_STATE (default /tmp/mh-browser.json), MH_SHOTS (default /tmp/mh-shots), MH_PROFILE (default /tmp/mh-profile),
//      MH_NO_EVAL=1 refuses `eval` (first-time-user testers see only the screen).
// Headless Chrome draws native <select> lists outside the page, where a scripted mouse can't click them; the driver
// draws the same list inside the page (agents/select-shim.js) so a click on an option works as it does for a person.
// A `viewport` stays set across `do` calls.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_CORE ?? '/tmp/pt/node_modules/puppeteer-core');
const STATE = process.env.MH_STATE ?? '/tmp/mh-browser.json';
const SHOTS = process.env.MH_SHOTS ?? '/tmp/mh-shots';
const PROFILE = process.env.MH_PROFILE ?? '/tmp/mh-profile';
const [cmd, arg1, arg2] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function start() {
  const dist = resolve(arg1 ?? 'app/dist'), port = Number(arg2 ?? 8799);
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`no index.html in ${dist}`);
  const srv = spawn('python3', ['-m', 'http.server', String(port)], { cwd: dist, detached: true, stdio: 'ignore' });
  srv.unref();
  mkdirSync(PROFILE, { recursive: true }); mkdirSync(SHOTS, { recursive: true });
  // Chrome runs as its own detached process (it must outlive this command); we attach over the DevTools port
  const dbg = port + 1000;
  const chrome = spawn(process.env.CHROME ?? '/usr/bin/google-chrome', ['--headless=new', `--remote-debugging-port=${dbg}`, `--user-data-dir=${PROFILE}`,
    '--no-sandbox', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--window-size=1440,900', '--no-first-run', 'about:blank'],
    { detached: true, stdio: 'ignore' });
  chrome.unref();
  let ws = '';
  for (let i = 0; i < 60 && !ws; i++) { await sleep(250); try { ws = (await (await fetch(`http://127.0.0.1:${dbg}/json/version`)).json()).webSocketDebuggerUrl; } catch { /* starting */ } }
  if (!ws) throw new Error('Chrome did not start');
  const browser = await puppeteer.connect({ browserWSEndpoint: ws, defaultViewport: null });
  const page = (await browser.pages())[0] ?? await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle0' }).catch(() => undefined);
  writeFileSync(STATE, JSON.stringify({ ws, base: `http://127.0.0.1:${port}/`, serverPid: srv.pid, chromePid: chrome.pid }));
  browser.disconnect();
  console.log(JSON.stringify({ ok: true, state: STATE, base: `http://127.0.0.1:${port}/` }));
  process.exit(0);
}

async function connect() {
  if (!existsSync(STATE)) throw new Error('browser not started – run: node docs/dev/agents/browser.mjs start');
  const st = JSON.parse(readFileSync(STATE, 'utf8'));
  const browser = await puppeteer.connect({ browserWSEndpoint: st.ws, defaultViewport: null });
  const pages = await browser.pages();
  const page = pages.at(-1);
  return { browser, page, st };
}

const findJs = text => `(() => { const q = ${JSON.stringify(text)}.toLowerCase(); const out = [];
  for (const el of document.querySelectorAll('button, a, [role=button], [role=menuitem], [role=tab], [role=option], [role=radio], label, input, select, textarea, li, h1, h2, h3, h4, span, div, p, td, th, text, tspan')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').trim();
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '';
    const t = (own || label || (['BUTTON','A','LABEL'].includes(el.tagName) ? el.textContent : '')).replace(/\\s+/g, ' ').trim();
    if (!t || !t.toLowerCase().includes(q)) continue;
    out.push({ tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || undefined, text: t.slice(0, 80), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), disabled: el.disabled || el.getAttribute('aria-disabled') === 'true' || undefined });
    if (out.length >= 25) break; }
  return out; })()`;

async function locate(page, t) {
  if (t.x !== undefined) return [t.x, t.y];
  if (t.selector) { const el = await page.$(t.selector); const b = el && await el.boundingBox(); if (!b) throw new Error(`not found: ${t.selector}`); return [b.x + b.width / 2, b.y + b.height / 2]; }
  if (t.text) {
    const hits = await page.evaluate(findJs(t.text));
    const exact = hits.find(h => h.text.toLowerCase() === t.text.toLowerCase()) ?? hits.find(h => ['button', 'a'].includes(h.tag) || h.role) ?? hits[0];
    if (!exact) throw new Error(`no visible element with text "${t.text}"`);
    return [exact.x, exact.y];
  }
  throw new Error('click needs x,y | text | selector');
}

async function run(page, act, errs) {
  switch (act.a) {
    case 'goto': { const st = JSON.parse(readFileSync(STATE, 'utf8')); await page.goto(act.url ?? `${st.base}${act.hash ?? ''}`, { waitUntil: 'domcontentloaded' }); await sleep(act.settle ?? 1200); return { url: page.url() }; }
    case 'click': { const [x, y] = await locate(page, act); await page.mouse.click(x, y, { button: act.button ?? 'left', clickCount: act.count ?? 1 }); await sleep(act.settle ?? 400); return { clicked: [x, y], url: page.url() }; }
    case 'move': await page.mouse.move(act.x, act.y, { steps: act.steps ?? 5 }); return { moved: [act.x, act.y] };
    case 'drag': { const [x0, y0] = act.from, [x1, y1] = act.to; await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: act.steps ?? 15 }); await page.mouse.up(); await sleep(act.settle ?? 400); return { dragged: [act.from, act.to] }; }
    case 'wheel': await page.mouse.move(act.x, act.y); await page.mouse.wheel({ deltaY: act.dy ?? 300 }); await sleep(300); return { wheel: act.dy };
    case 'type': await page.keyboard.type(String(act.text), { delay: act.delay ?? 30 }); await sleep(act.settle ?? 200); return { typed: act.text };
    case 'key': { const parts = String(act.key).split('+'); for (const k of parts.slice(0, -1)) await page.keyboard.down(k); await page.keyboard.press(parts.at(-1)); for (const k of parts.slice(0, -1).reverse()) await page.keyboard.up(k); await sleep(act.settle ?? 250); return { key: act.key }; }
    case 'upload': { const [x, y] = await locate(page, act.click); const [fc] = await Promise.all([page.waitForFileChooser({ timeout: 8000 }), page.mouse.click(x, y)]); await fc.accept([resolve(act.path)]); await sleep(act.settle ?? 2000); return { uploaded: act.path }; }
    case 'wait': await sleep(act.ms ?? 500); return { waited: act.ms ?? 500 };
    case 'waitFor': { const t0 = Date.now(), to = act.timeout ?? 15000; while (Date.now() - t0 < to) { const ok = act.selector ? !!(await page.$(act.selector)) : (await page.evaluate(findJs(act.text))).length > 0; if (ok) return { found: true, ms: Date.now() - t0 }; await sleep(250); } return { found: false, ms: to }; }
    case 'shot': { const p = join(SHOTS, `${act.name ?? Date.now()}.png`); await page.screenshot({ path: p, fullPage: !!act.full }); return { shot: p }; }
    case 'find': return { hits: await page.evaluate(findJs(act.text)) };
    case 'text': return { text: (await page.evaluate(() => document.body.innerText)).replace(/\n{3,}/g, '\n\n').slice(0, act.max ?? 6000) };
    case 'eval': if (process.env.MH_NO_EVAL) throw new Error('eval is not available to this tester'); return { value: await page.evaluate(act.js) };
    case 'errors': return { errors: errs };
    case 'viewport': { const vp = { width: act.width, height: act.height, isMobile: !!act.mobile, hasTouch: !!act.mobile, deviceScaleFactor: act.mobile ? 2 : 1 }; await page.setViewport(vp); const st = JSON.parse(readFileSync(STATE, 'utf8')); writeFileSync(STATE, JSON.stringify({ ...st, vp })); } return { viewport: [act.width, act.height] };
    default: throw new Error(`unknown action ${act.a}`);
  }
}

async function doActions() {
  const acts = [].concat(JSON.parse(arg1));
  const { browser, page } = await connect();
  const SHIM = readFileSync(new URL('./select-shim.js', import.meta.url), 'utf8');
  const shim = () => page.evaluate(SHIM).catch(() => undefined);
  { const st = JSON.parse(readFileSync(STATE, 'utf8')); if (st.vp) { const v = page.viewport(); if (!v || v.width !== st.vp.width || v.height !== st.vp.height || !!v.isMobile !== st.vp.isMobile) await page.setViewport(st.vp); } }
  await shim();
  const errs = [];
  page.on('pageerror', e => errs.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errs.push(`console: ${m.text().slice(0, 300)}`); });
  const results = [];
  for (const act of acts) {
    try { results.push({ a: act.a, ...(await run(page, act, errs)) }); await shim(); }
    catch (e) { results.push({ a: act.a, error: e.message }); break; }
  }
  browser.disconnect();
  console.log(JSON.stringify(results, null, 1));
  process.exit(0);
}

async function stop() {
  if (!existsSync(STATE)) return;
  const st = JSON.parse(readFileSync(STATE, 'utf8'));
  for (const pid of [st.chromePid, st.serverPid]) { try { process.kill(pid); } catch { /* gone */ } }
  console.log(JSON.stringify({ stopped: true }));
}

({ start, do: doActions, stop }[cmd] ?? (() => { console.error('usage: browser.mjs start|do|stop'); process.exit(2); }))()
  .catch(e => { console.error(e.message); process.exit(1); });
