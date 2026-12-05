// Plays every mission of every level with the keyboard only, by replaying
// each mission's hint, in French then English, in Chromium. A level passes
// when the results screen shows up with no click and no skipped mission.
// Levels are chained with the keyboard too: Enter on the home screen, Enter
// on each results screen, then R replays, Escape goes home and a digit opens
// a level.
// Usage: npm run build && npm test [-- --lang=fr] [-- --level=formulas] [-- --headed]
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', 'out', 'site');
const PORT = 8765;
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.whl': 'application/octet-stream', '.zip': 'application/zip', '.data': 'application/octet-stream' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(PORT, () => resolve(srv));
  });
}

const isMac = process.platform === 'darwin';
const key = (combo) => combo.split(/\+(?=.)/).map((k) => (k === 'Mod' ? (isMac ? 'Meta' : 'Control') : k === 'Ctrl' ? 'Control' : k === 'Space' ? ' ' : k)).join('+');

async function playLevel(page, levelId, startKey) {
  if (startKey) await page.keyboard.press(startKey);
  else await page.evaluate((id) => window.__gs.play(window.__gs.LEVELS.find((l) => l.id === id)), levelId);
  const title = await page.evaluate((id) => window.__gs.LEVELS.find((l) => l.id === id).title, levelId);
  await page.waitForFunction((title) => document.querySelector('.playbar .lvl')?.textContent.includes(title), title, { timeout: 5000 })
    .catch(() => { throw new Error(`${startKey ? `the ${startKey} key` : 'play()'} did not start "${title}"`); });
  const n = await page.evaluate((id) => window.__gs.LEVELS.find((l) => l.id === id).missions.length, levelId);
  for (let i = 0; i < n; i++) {
    // Wait for mission i to be loaded and running.
    await page.waitForFunction((i) => {
      const cur = [...document.querySelectorAll('.progress span')].findIndex((s) => s.className === 'cur');
      return cur === i && document.querySelector('.overlay') && !document.querySelector('.overlay').classList.contains('show');
    }, i, { timeout: 60000 });
    const steps = await page.evaluate(({ id, i }) => window.__gs.LEVELS.find((l) => l.id === id).missions[i].steps(), { id: levelId, i });
    const text = await page.textContent('.mission-text');
    const frame = page.frames().find((f) => f !== page.mainFrame());
    await page.waitForTimeout(300);
    for (const s of steps) {
      if (s.startsWith('type:')) await page.keyboard.type(s.slice(5), { delay: 15 });
      else if (s.startsWith('menu:')) {
        const labels = s.slice(5).split('|');
        let ok = false;
        for (let k = 0; k < 25 && !ok; k++) {
          await page.keyboard.press('ArrowDown');
          await page.waitForTimeout(40);
          const cur = await frame.evaluate(() => document.activeElement?.textContent || '');
          ok = labels.some((l) => cur.includes(l));
        }
        if (!ok) throw new Error(`menu item not found: ${labels.join(' / ')}`);
        await page.keyboard.press('Enter');
      } else await page.keyboard.press(key(s));
      await page.waitForTimeout(120);
    }
    const passed = await page.waitForFunction((i) => {
      const spans = [...document.querySelectorAll('.progress span')];
      return !spans.length || spans[i]?.className === 'ok' || document.querySelector('.overlay.win');
    }, i, { timeout: 8000 }).then(() => true, () => false);
    if (!passed) {
      await page.screenshot({ path: path.join(__dirname, `fail-${levelId}-${i + 1}.png`) });
      const state = await frame.evaluate(() => {
        const gd = window.gristDocPageModel.gristDoc.get();
        const sec = gd.viewModel.activeSection(), t = gd.docData.getTable(sec.tableId()), c = gd.cursorPosition.get();
        const col = sec.viewFields().peek()[c.fieldIndex]?.colId();
        return JSON.stringify({ cursor: c, cell: col && typeof c.rowId === 'number' ? `${col}=${JSON.stringify(t.getValue(c.rowId, col))}` : null });
      }).catch((e) => String(e));
      throw new Error(`${levelId} mission ${i + 1} not completed: ${text}\n  steps: ${steps.join(' , ')}\n  state: ${state}`);
    }
    console.log(`  ✓ ${i + 1}. ${text.replace(/^\d+\/\d+/, '')}`);
  }
  await page.waitForSelector('.result .total', { timeout: 10000 });
  const total = await page.textContent('.result .total');
  const grid = await page.textContent('.result .grid');
  const stars = (await page.textContent('.result .stars-big .stars')).replace(/[^★]/g, '').length - (await page.textContent('.result .stars-big .off')).length;
  console.log(`  → ${total} ${grid} ${stars}★`);
  if (/🟥/.test(grid)) throw new Error('skipped mission');
  return stars;
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  let failed = 0;
  for (const lang of arg('lang') ? [arg('lang')] : ['fr', 'en']) {
    const ctx = await browser.newContext({ locale: lang === 'fr' ? 'fr-FR' : 'en-US', viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('  page error:', e.message));
    await page.goto(`http://localhost:${PORT}/?lang=${lang}`);
    await page.waitForFunction(() => window.__gs);
    const ids = await page.evaluate(() => window.__gs.LEVELS.map((l) => l.id));
    const one = arg('level');
    for (const [k, id] of (one ? [one] : ids).entries()) {
      console.log(`[${lang}] ${id}`);
      // All levels in a row: Enter starts level 1 from home, then Enter on each results screen opens the next one.
      try { await playLevel(page, id, one ? null : 'Enter'); }
      catch (e) {
        failed++; console.log('  ✗', e.message);
        await page.screenshot({ path: path.join(__dirname, `fail-${lang}-${id}.png`) });
        if (!one) break; // the chain is broken
        await page.evaluate(() => window.__gs.home());
      }
    }
    if (!one && !failed) {
      console.log(`[${lang}] keyboard navigation`);
      try {
        const last = ids[ids.length - 1];
        await playLevel(page, last, 'r');
        console.log('  ✓ R replays the level');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.home', { timeout: 3000 });
        console.log('  ✓ Escape goes back to the levels');
        await page.keyboard.press('3');
        const t3 = await page.evaluate(() => window.__gs.LEVELS[2].title);
        await page.waitForFunction((t) => document.querySelector('.playbar .lvl')?.textContent.includes(t), t3, { timeout: 3000 });
        console.log('  ✓ 3 opens level 3');
        await page.evaluate(() => window.__gs.home());
        await page.keyboard.press('a');
        await page.waitForFunction(() => /🎲/.test(document.querySelector('.playbar .lvl')?.textContent || ''), null, { timeout: 3000 });
        console.log('  ✓ A opens the random challenge');
      } catch (e) { failed++; console.log('  ✗', e.message); }
    }
    await ctx.close();
  }
  await browser.close();
  srv.close();
  if (failed) { console.log(`${failed} level(s) failed`); process.exit(1); }
  console.log('All levels passed');
})();
