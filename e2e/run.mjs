// Plays a full match between two phone-sized browsers against the production build.
// Needs Google Chrome. Screenshots go to e2e/shots.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const SERVER = 8799;
const SITE = 4199;
const BASE = `http://localhost:${SITE}/hanafuda/`;
const env = { ...process.env, VITE_PLAYBACK_SPEED: '20', VITE_SERVER_URL: `ws://localhost:${SERVER}`, PORT: String(SERVER), ALLOWED_ORIGINS: `http://localhost:${SITE}` };
const vite = 'node_modules/.bin/vite';
const children = [];
const run = (cmd, args) => children.push(spawn(cmd, args, { env, stdio: 'inherit' }));
mkdirSync('e2e/shots', { recursive: true });

async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${url} did not start`);
}

let browser;
try {
  execFileSync('npm', ['run', 'build', '-w', 'server'], { stdio: 'ignore' });
  execFileSync(vite, ['build', 'client', '--outDir', 'dist-e2e', '--logLevel', 'warn'], { env, stdio: 'inherit' });
  run('node', ['server/dist/server.mjs']);
  run(vite, ['preview', 'client', '--outDir', 'dist-e2e', '--port', String(SITE), '--strictPort']);
  await Promise.all([waitFor(`http://localhost:${SERVER}/health`), waitFor(BASE)]);

  browser = await chromium.launch({ channel: 'chrome' });
  const problems = [];
  const phone = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
    page.on('dialog', (d) => d.accept());
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${name}: ${r.status()} ${r.url()}`); });
    return page;
  };
  const shot = (p, name) => p.screenshot({ path: `e2e/shots/${name}.png` });

  const a = await phone('a');
  const b = await phone('b');
  await a.goto(BASE);
  await shot(a, '1-home');
  await a.getByRole('button', { name: '3', exact: true }).click();
  await a.getByRole('button', { name: 'Create room' }).click();
  const code = await a.locator('.code').textContent();
  await shot(a, '2-lobby');
  await b.goto(`${BASE}#/r/${code}`);
  await Promise.all([a, b].map((p) => p.locator('.game').waitFor()));
  await shot(a, '3-game');

  const layoutOk = (p) => p.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    const bad = [];
    if (document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls');
    for (const who of document.querySelectorAll('.who')) if (who.scrollWidth > who.clientWidth) bad.push('player header overflows');
    for (const sel of ['.field', '.hand']) {
      const box = document.querySelector(sel)?.getBoundingClientRect();
      if (!box) continue;
      for (const c of document.querySelectorAll(`${sel} .card`)) {
        const r = c.getBoundingClientRect();
        if (r.width < 30) bad.push(`${sel} card only ${r.width}px wide`);
        if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 8 || r.bottom > box.bottom + 1) bad.push(`${sel} card clipped`);
      }
    }
    return bad;
  });

  const seen = new Set();
  const once = async (p, name) => { if (!seen.has(name)) { seen.add(name); await shot(p, name); } };
  let turns = 0;
  const deadline = Date.now() + 60_000;
  while (!(await a.getByRole('button', { name: 'Rematch' }).isVisible())) {
    assert(Date.now() < deadline, 'match takes too long');
    let moved = false;
    for (const p of [a, b]) {
      const next = p.getByRole('button', { name: 'Next round' });
      if (await next.isVisible()) {
        await once(p, '7-round-end');
        await next.click();
        await next.waitFor({ state: 'hidden' });
        const rival = p === a ? b : a;
        assert(!(await rival.getByRole('button', { name: 'Next round' }).isVisible()));
        moved = true;
        continue;
      }
      if (!(await p.locator('.status.active').isVisible())) continue;
      const choices = p.locator('.choose .card-button');
      const koikoi = p.locator('.actions button', { hasText: 'Koi-koi' });
      const before = await p.locator('.game').getAttribute('data-ver');
      if (await choices.count()) {
        await once(p, '5-choose');
        await choices.first().click();
      } else if (await koikoi.isVisible()) {
        await once(p, '6-decide');
        assert(await p.locator('.held .card').count() > 0, 'hand hidden while deciding');
        await koikoi.click();
      } else if (await p.locator('.hand .card-button').count()) {
        turns++;
        assert.deepEqual(await layoutOk(p), []);
        if (turns === 9) {
          await shot(p, '4-midgame');
          await p.getByRole('button', { name: 'Chronicle' }).click();
          assert.equal(await p.locator('.chronicle li').count(), 8);
          await shot(p, '4-chronicle');
          await p.getByRole('button', { name: 'Close' }).click();
        }
        if (turns === 5) {
          // Reload mid-turn: must return to the same seat and hand.
          const hand = () => p.locator('.hand img').evaluateAll((x) => x.map((i) => i.dataset.card));
          const kept = await hand();
          await p.reload();
          await p.locator('.status.active').waitFor();
          assert.deepEqual(await hand(), kept);
        }
        if (turns === 7) {
          const rival = p === a ? b : a;
          await rival.goto('about:blank');
          await p.getByText('Opponent is offline').waitFor();
          await shot(p, '4-offline');
          await rival.goto(BASE);
          await rival.getByRole('button', { name: `Return to room ${code}` }).click();
          await p.locator('.status.active').getByText('Your turn').waitFor();
        }
        const card = p.locator('.hand .card-button').first();
        await card.click();
        await card.click();
      } else continue;
      moved = true;
      await p.waitForFunction((h) => document.querySelector('.game')?.dataset.ver > Number(h), before);
    }
    if (!moved) await a.waitForTimeout(20);
  }
  await shot(a, '8-match-end');
  await a.getByRole('button', { name: 'Yaku' }).click();
  await shot(a, '9-yaku');
  await a.getByRole('button', { name: 'Close' }).click();
  await a.getByRole('button', { name: 'Leave game' }).last().click();
  // The other player keeps the final result until they leave themselves.
  await b.getByText('Your opponent left the game.').waitFor();
  assert(await b.locator('.result h2').isVisible());
  assert(await b.getByRole('button', { name: 'Rematch' }).isDisabled());
  await shot(b, '8-opponent-left');
  await b.getByRole('alert').getByRole('button', { name: 'Close' }).click();
  await b.locator('.result').getByRole('button', { name: 'Leave game' }).click();
  await b.getByRole('button', { name: 'Create room' }).waitFor();

  // The home screen and the yaku reference work offline.
  await b.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await b.reload();
  await b.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await b.context().setOffline(true);
  await b.reload();
  await b.getByRole('button', { name: 'Yaku reference' }).click();
  const broken = await b.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('.yaku-cards img')];
    return imgs.length > 48 && imgs.every((i) => i.complete) && { bad: imgs.filter((i) => !i.naturalWidth).length };
  });
  assert.equal((await broken.jsonValue()).bad, 0, 'card art missing offline');
  await shot(b, '10-offline-yaku');
  assert.deepEqual(problems, []);
  console.log(`OK: full match, ${turns} turns, screenshots in e2e/shots`);
} finally {
  await browser?.close();
  children.forEach((c) => c.kill());
}
