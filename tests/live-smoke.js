'use strict';
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('./playwright');
const extensionPath = process.env.KR_EXTENSION_PATH || path.resolve(__dirname, '..');

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-live-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(tmp, {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: ['--disable-extensions-except=' + extensionPath, '--load-extension=' + extensionPath]
    });
    const kp = await context.newPage();
    let chain = { kinopoisk: false, button: false, redirected: false };
    let page;
    try {
      const response = await kp.goto('https://www.kinopoisk.ru/film/689/', { waitUntil: 'domcontentloaded', timeout: 20000 });
      chain.kinopoisk = response?.status() || false;
      const link = kp.locator('#kinokino-link-extension a#open-kinokino');
      await link.waitFor({ timeout: 10000 });
      assert.equal(await link.getAttribute('href'), 'https://www.kinokino.win/film/689/');
      chain.button = true;
      const opened = context.waitForEvent('page', { timeout: 10000 });
      await link.click();
      page = await opened;
      await page.waitForURL(/\/film\/689\/?$/, { timeout: 20000 });
      chain.redirected = new URL(page.url()).hostname === 'fixtyflux.cfd';
    } catch (error) {
      chain.failure = error.message.slice(0, 200);
      page ||= await context.newPage();
      await page.goto('https://www.kinokino.win/film/689/', { waitUntil: 'domcontentloaded', timeout: 35000 });
    }
    await kp.close();
    const siteErrors = [];
    let stage = 'initial load';
    page.on('pageerror', error => siteErrors.push({ stage, message: error.message.slice(0, 180), stack: (error.stack || '').split('\n').slice(0, 5).join('\n').slice(0, 1200) }));
    await page.waitForSelector('#kr-current-title', { timeout: 25000 });
    await page.waitForSelector('#kr-player-slot iframe.kinobox__iframe', { timeout: 25000 });
    await page.waitForTimeout(4000);
    stage = 'library and same-film navigation';
    await page.evaluate(() => { window.liveFrame = document.querySelector('#kr-player-slot iframe'); });
    await page.locator('[data-action="save-current"]').click();
    await page.waitForFunction(() => document.getElementById('kr-saved-count').textContent === '1');
    await page.locator('[data-action="saved"]').click();
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'live-library.png'), fullPage: false });
    await page.locator('#kr-saved-items [data-film-id="689"]').click();
    await page.waitForFunction(() => !document.getElementById('kr-library').open);
    assert.ok(await page.evaluate(() => window.liveFrame === document.querySelector('#kr-player-slot iframe')), 'live same-film return preserved iframe');
    stage = 'history escape';
    await page.locator('[data-action="continue"]').click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('kr-library').open);
    stage = 'sources escape';
    await page.locator('[data-action="sources"]').click();
    assert.ok(await page.locator('.kr-source-choice').count() > 0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#kr-source-list').isVisible(), false);
    await page.locator('[data-action="save-current"]').click();
    await page.waitForFunction(() => document.getElementById('kr-saved-count').textContent === '0');
    stage = 'recommendation navigation and return';
    const originalUrl = page.url();
    await page.evaluate(() => { window.liveFrameBeforeRecommendation = document.querySelector('#kr-player-slot iframe'); });
    const openInNewTab = async locator => {
      const id = await locator.getAttribute('data-film-id');
      assert.equal(await locator.getAttribute('target'), '_blank');
      assert.match(await locator.getAttribute('rel'), /noopener noreferrer/);
      const opened = context.waitForEvent('page', { timeout: 15000 });
      await locator.click();
      const destination = await opened;
      await destination.waitForURL(new RegExp('/film/' + id + '/?$'), { timeout: 20000 });
      await destination.waitForSelector('#kr-current-title', { timeout: 20000 });
      const result = { id, title: await destination.locator('#kr-current-title').innerText(), url: destination.url() };
      await destination.close();
      result.originalUrl = page.url();
      result.sameIframe = await page.evaluate(() => window.liveFrameBeforeRecommendation === document.querySelector('#kr-player-slot iframe'));
      return result;
    };
    const nextFilmReturn = await openInNewTab(page.locator('#kr-next-card a'));
    const recommendation = page.locator('#kr-recommend-cards a[data-film-id]').first();
    assert.ok(await recommendation.count() > 0, 'live recommendations are available');
    const recommendationReturn = await openInNewTab(recommendation);
    const embeddedFrames = [];
    for (const frame of page.frames()) {
      if (!frame.url().startsWith('https://theatre.stravers.live/')) continue;
      try {
        embeddedFrames.push(await frame.evaluate(() => ({
          bridge: document.documentElement.dataset.krBridge || '',
          referrer: document.referrer ? new URL(document.referrer).origin : '',
          videos: [...document.querySelectorAll('video')].map(video => ({
            id: video.id, className: video.className, visible: video.getBoundingClientRect().width > 0
          }))
        })));
      } catch (_) { embeddedFrames.push({ bridge: 'uninspectable' }); }
    }
    const observed = await page.evaluate(() => ({
      finalUrl: location.href,
      title: document.querySelector('#kr-current-title')?.textContent,
      next: document.querySelector('#kr-next-card')?.textContent?.trim().slice(0, 160),
      sourceChoices: document.querySelectorAll('.kinobox__menuItem').length,
      iframeHost: (() => { try { return new URL(document.querySelector('iframe.kinobox__iframe')?.src).host; } catch (_) { return ''; } })(),
      pageWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      playerStatus: document.querySelector('#kr-player-status')?.textContent
    }));
    const destination = path.join(__dirname, 'artifacts', 'live.png');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    await page.screenshot({ path: destination, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await page.evaluate(() => ({
      viewport: window.innerWidth,
      pageWidth: document.documentElement.scrollWidth,
      nextVisible: !!document.querySelector('#kr-next-card')?.textContent?.trim(),
      overflowing: [...document.querySelectorAll('body *')].map(element => ({
        name: element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') +
          (typeof element.className === 'string' && element.className.trim() ? '.' + element.className.trim().replace(/\s+/g, '.') : ''),
        right: Math.round(element.getBoundingClientRect().right)
      })).filter(item => item.right > window.innerWidth + 1).slice(0, 10)
    }));
    const mobileScreenshot = path.join(__dirname, 'artifacts', 'live-mobile.png');
    await page.screenshot({ path: mobileScreenshot, fullPage: true });
    console.log(JSON.stringify({
      chain, observed, embeddedFrames, mobile,
      liveLibraryReturn: true,
      nextFilmReturn,
      recommendationReturn,
      siteErrors: siteErrors.slice(0, 5),
      screenshots: [destination, mobileScreenshot]
    }, null, 2));
    if (!observed.title || !observed.iframeHost) process.exitCode = 1;
    if (mobile.pageWidth > mobile.viewport + 2 || !mobile.nextVisible) process.exitCode = 1;
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
