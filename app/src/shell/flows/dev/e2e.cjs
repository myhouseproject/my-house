// Synthetic E2E of workflows in headless Chrome (puppeteer-core), against the Vite dev server serving the harness.
// Usage: npx vite --port 5191 & node src/shell/flows/dev/e2e.cjs [baseUrl] [outDir]
// Env: PUPPETEER_CORE (default /tmp/pt/node_modules/puppeteer-core), CHROME (default /usr/bin/google-chrome).
// Flow (desktop 1440×900 and phone 390×844): New workspace → choose "Projekt wnętrz" → create components from tasks
// (next-step button, a task's ＋ menu, the task panel), check auto-wiring, task filter, assignment by drop and by menu.
const puppeteer = require(process.env.PUPPETEER_CORE || '/tmp/pt/node_modules/puppeteer-core');
const fs = require('node:fs');
const base = process.argv[2] || 'http://127.0.0.1:5191';
const out = process.argv[3] || '/tmp/flows-out';
fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };

async function rows(p) { return p.$$eval('[data-component]', els => els.map(e => ({ id: e.getAttribute('data-component'), text: e.textContent }))); }
async function clickMenuItem(p, text) {
  await p.waitForSelector('[role=menu]');
  const ok = await p.$$eval('[role=menuitem]', (els, t) => { const el = els.find(e => e.textContent.includes(t)); if (el) { el.click(); return true; } return false; }, text);
  assert(ok, `menu item "${text}" not found`);
}

async function newWorkspace(p, name, flow) {
  await p.goto(`${base}/src/shell/flows/dev/harness.html#/home`, { waitUntil: 'networkidle0' });
  await p.waitForSelector('[data-testid=new-ws]', { timeout: 30000 });
  await p.click('[data-testid=new-ws]');
  await p.waitForSelector('[role=dialog] input');
  // default is "Bez przepływu"
  const def = await p.$eval('[data-flow=none]', e => e.getAttribute('aria-checked'));
  assert(def === 'true', 'default choice must be "Bez przepływu"');
  await p.type('[role=dialog] input', name);
  await p.click(`[data-flow=${flow}]`);
  await p.click('[data-testid=ws-create]');
  await p.waitForSelector('.fl-view [data-task]', { timeout: 20000 });
}

async function desktop(b) {
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setViewport({ width: 1440, height: 900 });
  await newWorkspace(p, 'Wnętrza test', 'projekt-wnetrz');
  const tasks = await p.$$eval('.fl-view [data-task]', els => els.map(e => e.getAttribute('data-task')));
  assert(tasks.length === 9, `expected 9 tasks, got ${tasks.length}`);
  assert((await rows(p)).length === 0, 'flow without starters must not create components');
  await p.screenshot({ path: `${out}/1-flow.png` });

  // 1) next step: create the first recommended component of the first empty task
  await p.click('[data-next=create]');
  await p.waitForFunction(() => document.querySelectorAll('[data-component]').length === 1);
  // 2) the ＋ menu of "Układ i bryła": floor plan, then building model
  for (const type of ['Rzut kondygnacji', 'Model budynku']) {
    await p.click('[data-task=uklad] .fl-card__add button');
    await clickMenuItem(p, `Utwórz: ${type}`);
    await sleep(300);
  }
  // 3) the task panel of "Wykończenia": Okładziny
  await p.click('[data-task=wykonczenia] .fl-card__head');
  await p.waitForSelector('.fl-panel [data-create-type="myhouse.cladding"]');
  await p.click('.fl-panel [data-create-type="myhouse.cladding"]');
  await sleep(400);
  // filter: selected task shows only its components
  let r = await rows(p);
  assert(r.length === 1 && /Okładziny/.test(r[0].text), `task filter should show the cladding only, got ${JSON.stringify(r)}`);
  assert(/1 ←/.test(r[0].text), 'cladding should be auto-wired to the building model (1 input connection)');
  await p.screenshot({ path: `${out}/2-task-panel.png` });
  await p.click('.fl-panel button[aria-label^=Zamknij]');
  await sleep(200);
  r = await rows(p);
  assert(r.length === 4, `expected 4 components, got ${r.length}`);
  const model = r.find(x => /Model budynku/.test(x.text));
  assert(/1 ←/.test(model.text), 'model should read the floor plan');
  const chips = await p.$$eval('[data-task=uklad] [data-chip]', els => els.length);
  assert(chips === 2, `Układ i bryła should show 2 components, got ${chips}`);
  const state = await p.$eval('[data-task=uklad]', e => e.getAttribute('data-state'));
  assert(state !== 'empty', `uklad state should not be empty (${state})`);

  // 4) assign by drop: drag the documents row onto "Dokumentacja"
  const docs = r.find(x => /Dokumentacja/.test(x.text) || /Dokument/.test(x.text));
  await p.evaluate(id => {
    const dt = new DataTransfer(); dt.setData('application/x-myhouse-component', id);
    const card = document.querySelector('[data-task=dokumentacja]');
    card.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    card.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, docs.id);
  await sleep(300);
  const inDocs = await p.$$eval('[data-task=dokumentacja] [data-chip]', els => els.map(e => e.getAttribute('data-chip')));
  assert(inDocs.includes(docs.id), 'drop should assign the component to the task');
  // 5) assign by the row menu (non-drag alternative)
  await p.click(`[data-component="${model.id}"] button[aria-haspopup=menu]`);
  await clickMenuItem(p, 'Przypisz do zadania: Wizualizacje');
  await sleep(300);
  const inViz = await p.$$eval('[data-task=wizualizacje] [data-chip]', els => els.map(e => e.getAttribute('data-chip')));
  assert(inViz.includes(model.id), 'menu should assign the component');
  // 6) add a custom task through the toolbar
  await p.click('[data-add-task]');
  await clickMenuItem(p, 'Sprawdź');
  await p.waitForSelector('[data-task=sprawdz]');
  await p.screenshot({ path: `${out}/3-done.png` });
  assert(!errs.length, `page errors: ${errs.join(' | ')}`);
  await p.close();
  return { tasks: tasks.length, components: r.length };
}

async function phone(b) {
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await newWorkspace(p, 'Łazienka telefon', 'projekt-lazienki');
  assert(await p.$('.fl-view.is-phone .fl-list'), 'phone layout should render the vertical task list');
  await p.click('[data-next=create]');
  await p.waitForFunction(() => document.querySelectorAll('[data-component]').length === 1);
  await p.click('[data-task=armatura] .fl-card__head');
  await p.waitForSelector('[role=dialog] .fl-panel');
  await p.click('[role=dialog] [data-create-type="myhouse.bathroom"]');
  await sleep(300);
  await p.screenshot({ path: `${out}/4-phone.png` });
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  assert(wide <= 392, `no horizontal page overflow on phone (scrollWidth ${wide})`);
  assert(!errs.length, `page errors: ${errs.join(' | ')}`);
  await p.close();
  return { ok: true };
}

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const res = {};
  let fail = false;
  for (const [name, fn] of [['desktop', desktop], ['phone', phone]]) {
    try { res[name] = await fn(b); console.log(`✓ ${name}`, JSON.stringify(res[name])); }
    catch (e) { fail = true; console.log(`✗ ${name}: ${e.message}`); }
  }
  await b.close();
  process.exit(fail ? 1 : 0);
})();
