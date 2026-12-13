// Offline Kinopoisk route tests in an isolated Chromium profile.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('./playwright');
const extensionPath = path.resolve(__dirname, '..');
const contentPath = path.join(extensionPath, 'content.js');
const outputPath = process.env.KR_TEST_ARTIFACTS || path.join(__dirname, 'artifacts');
fs.mkdirSync(outputPath, { recursive: true });
const HOST = '#kinokino-link-extension';
const LINK = `${HOST} a#open-kinokino`;

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-kp-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(tmp, {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1280, height: 800 },
      args: ['--disable-extensions-except=' + extensionPath, '--load-extension=' + extensionPath]
    });
    const errors = [];
    const html = '<!doctype html><html lang="ru"><head><title>Карточка фильма</title></head><body><main><h1>Кинопоиск</h1></main></body></html>';
    for (const host of ['www.kinopoisk.ru', 'kinopoisk.ru', 'kp-test.invalid']) {
      await context.route(`https://${host}/**`, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    }

    const hops = [];
    await context.route('https://www.kinokino.win/**', route => {
      const url = new URL(route.request().url());
      hops.push(url.href);
      // Client-side redirect fixture keeps every request inside Playwright interception.
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><script>location.replace('https://fixtyflux.cfd${url.pathname}')</script>` });
    });
    await context.route('https://fixtyflux.cfd/**', route => {
      hops.push(route.request().url());
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Kino Room redirect fixture</title><p>Redirect reached</p>' });
    });

    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('https://www.kinopoisk.ru/film/689?source=tracking');
    const link = page.locator(LINK);
    await link.waitFor();
    assert.equal(await page.locator(HOST).count(), 1, 'one floating button on the film page');
    assert.equal(await link.getAttribute('href'), 'https://www.kinokino.win/film/689/');
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.match(await link.getAttribute('rel'), /noopener/);
    assert.match(await link.getAttribute('rel'), /noreferrer/);
    assert.match(await link.getAttribute('aria-label'), /новая вкладка/);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.ok(await link.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.height >= 44;
    }), 'Kinopoisk action fits and is touch accessible at 320px');
    await link.screenshot({ path: path.join(outputPath, 'kinopoisk-button-320.png') });
    await page.setViewportSize({ width: 1280, height: 800 });

    const popupPromise = page.waitForEvent('popup');
    await link.press('Enter');
    const popup = await popupPromise;
    await popup.waitForURL('https://fixtyflux.cfd/film/689/');
    assert.deepEqual(hops, [
      'https://www.kinokino.win/film/689/',
      'https://fixtyflux.cfd/film/689/'
    ], 'keyboard activation follows the simulated cross-domain redirect');
    await popup.close();

    // Kinopoisk can navigate without reloading the document.
    await page.evaluate(() => history.pushState({}, '', '/series/321/season/3?ref=ignored'));
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.shadowRoot?.querySelector('a')?.href === 'https://www.kinokino.win/series/321/');
    assert.equal(await page.locator(HOST).count(), 1, 'SPA navigation reuses the button');
    await page.evaluate(() => history.replaceState({}, '', '/film/4374/cast/?utm=ignored'));
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.shadowRoot?.querySelector('a')?.href === 'https://www.kinokino.win/film/4374/');

    await page.evaluate(() => history.pushState({}, '', '/person/4374/'));
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.hidden === true);
    assert.equal(await link.isVisible(), false, 'hidden on unrelated pages');
    await page.evaluate(() => history.replaceState({}, '', '/film/1234567890/'));
    assert.equal(await link.isVisible(), false, 'reject IDs not supported by Kino Room');
    await page.evaluate(() => history.replaceState({}, '', '/series/89/'));
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.hidden === false);
    assert.equal(await link.getAttribute('href'), 'https://www.kinokino.win/series/89/');

    await page.evaluate(() => document.querySelector('#kinokino-link-extension').remove());
    await page.waitForSelector(HOST, { state: 'attached' });
    assert.equal(await page.locator(HOST).count(), 1, 'button is restored after dynamic DOM replacement');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.shadowRoot?.querySelector('a')?.href === 'https://www.kinokino.win/film/4374/');
    await page.goForward();
    await page.waitForFunction(() => document.querySelector('#kinokino-link-extension')?.shadowRoot?.querySelector('a')?.href === 'https://www.kinokino.win/series/89/');

    await page.goto('https://kinopoisk.ru/series/25/');
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), 'https://www.kinokino.win/series/25/');

    // Re-evaluate the script in the same execution world; only one host/timer may exist.
    const manual = await context.newPage();
    await manual.goto('https://kp-test.invalid/film/22/');
    await manual.addScriptTag({ path: contentPath });
    await manual.addScriptTag({ path: contentPath });
    assert.equal(await manual.locator(HOST).count(), 1, 'repeated content script execution is idempotent');
    assert.equal(await manual.locator(LINK).getAttribute('href'), 'https://www.kinokino.win/film/22/');
    await manual.close();

    assert.deepEqual(errors, [], 'no errors in the Kinopoisk document');
    console.log('PASS: film/series canonical links, keyboard/new tab/redirect, both Kinopoisk hosts, SPA/Back/Forward, hidden routes, DOM recovery, duplicate injection');

    if (process.argv.includes('--live')) {
      await context.unroute('https://www.kinopoisk.ru/**');
      const live = await context.newPage();
      await live.route('**/*', route => {
        const request = route.request();
        if (request.resourceType() === 'media' || /\.(mp4|webm|m3u8|mpd)(?:\?|$)/i.test(request.url())) {
          return route.abort();
        }
        return route.continue();
      });
      try {
        const response = await live.goto('https://www.kinopoisk.ru/film/689/', {
          waitUntil: 'domcontentloaded', timeout: 20000
        });
        await live.locator(LINK).waitFor({ timeout: 10000 });
        assert.equal(await live.locator(LINK).getAttribute('href'), 'https://www.kinokino.win/film/689/');
        await live.screenshot({ path: path.join(outputPath, 'kinopoisk-live.png'), fullPage: false });
        console.log('LIVE SMOKE: public Kinopoisk film page, HTTP ' + response?.status() + ', button visible; no login or video playback');
      } finally {
        await live.close();
      }
    }
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
