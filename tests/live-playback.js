'use strict';
// Ordinary player interaction only. No stream extraction, download or security changes.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { chromium } = require('./playwright');

const root = path.resolve(__dirname, '..');
const version = process.env.KR_VERSION || require('../manifest.json').version;
const baseline = process.argv.includes('--baseline');
const output = path.join(__dirname, 'artifacts');
const report = { version, baseline, chain: {}, checks: {}, errors: [], mediaResponses: {}, failedRequests: {} };

function count(target, key) { target[key] = (target[key] || 0) + 1; }
function safeHost(url) { try { return new URL(url).hostname; } catch (_) { return 'unknown'; } }
async function clickNativePlay(page, resume = false) {
  const iframe = page.frameLocator('iframe.kinobox__iframe');
  const nativeResume = iframe.getByText('Продолжить просмотр', { exact: true }).filter({ visible: true });
  const useResume = resume && await nativeResume.count() > 0;
  const candidates = useResume ? nativeResume : iframe.locator('.allplay__control--overlaid:visible, button[data-plyr="play"]:visible, button[data-allplay="play"]:visible, button[aria-label="Play" i]:visible, button[aria-label="Воспроизвести" i]:visible');
  const observations = [];
  for (let i = 0; i < Math.min(await candidates.count(), 6); i++) {
    const target = candidates.nth(i);
    try {
      await target.scrollIntoViewIfNeeded({ timeout: 3000 });
      const box = await target.boundingBox();
      const hit = await target.evaluate(element => {
        const r = element.getBoundingClientRect();
        const point = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { allowed: !!point && (point === element || element.contains(point)), target: String(element.className).slice(0, 100), hit: String(point?.className || '').slice(0, 100) };
      });
      observations.push(hit);
      if (!box || !hit.allowed) continue;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const topHit = await page.evaluate(({ x, y }) => {
        const e = document.elementFromPoint(x, y);
        return !!e && e.matches('iframe.kinobox__iframe');
      }, { x, y });
      if (!topHit) { hit.topFrameObstructed = true; continue; }
      // Real mouse input on an unobstructed native control, without forcing a click.
      await page.mouse.click(x, y);
      return { clicked: true, method: useResume ? 'native-resume' : 'native-play', observations };
    } catch (error) {
      observations.push({ error: error.message.split('\n')[0].slice(0, 150) });
    }
  }
  return { clicked: false, observations };
}
async function snapshot(page) {
  const frame = page.frames().find(f => f.url().startsWith('https://theatre.stravers.live/'));
  if (!frame) return { frame: false };
  try {
    return await frame.evaluate(() => {
      const v = document.querySelector('video#player.allplay__video, video.allplay__video');
      return v ? {
        frame: true, video: true, time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : null,
        paused: v.paused, readyState: v.readyState, networkState: v.networkState, seeking: v.seeking,
        error: v.error?.code || null, seekable: v.seekable.length, ended: v.ended,
        advertisementVisible: [...document.querySelectorAll('video')].some(a => a !== v && a.getBoundingClientRect().width > 0 && !a.paused),
        decodedFrames: v.getVideoPlaybackQuality?.().totalVideoFrames || 0
      } : { frame: true, video: false };
    });
  } catch (_) { return { frame: true, uninspectable: true }; }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-live-playback-'));
  const extension = path.join(tmp, 'extension');
  let context;
  try {
    if (!baseline) execFileSync('python', ['-m', 'zipfile', '-e', path.resolve(root, '../KinoRoom-' + version + '.zip'), extension]);
    context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
      channel: 'chromium', headless: true, viewport: { width: 1440, height: 900 },
      args: baseline ? [] : ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
    });
    const track = page => {
      page.on('pageerror', err => {
        if (report.errors.length < 20) report.errors.push({ message: err.message.slice(0, 180), host: safeHost((err.stack || '').match(/https?:\/\/[^\s)]+/)?.[0] || '') });
      });
      page.on('response', res => {
        if (res.request().resourceType() === 'media') count(report.mediaResponses, safeHost(res.url()) + ' ' + res.status());
      });
      page.on('requestfailed', req => {
        if (req.resourceType() === 'media' || req.resourceType() === 'document') count(report.failedRequests, safeHost(req.url()) + ' ' + (req.failure()?.errorText || 'failed'));
      });
    };
    context.on('page', track);
    let page = await context.newPage();
    if (!baseline) {
      const kp = page;
      const response = await kp.goto('https://www.kinopoisk.ru/film/689/', { waitUntil: 'domcontentloaded', timeout: 25000 });
      report.chain.kinopoisk = response?.status();
      const button = kp.locator('#kinokino-link-extension a#open-kinokino');
      await button.waitFor({ timeout: 10000 });
      const opened = context.waitForEvent('page', { timeout: 10000 });
      await button.click();
      page = await opened;
      await page.waitForURL(/\/film\/689\/?$/, { timeout: 20000 });
      await kp.close();
      await page.waitForSelector('#kr-current-title', { timeout: 20000 });
      await page.waitForSelector('#kr-player-slot iframe.kinobox__iframe', { timeout: 20000 });
    } else await page.goto('https://www.kinokino.win/film/689/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    report.chain.redirectedHost = new URL(page.url()).hostname;
    await page.waitForSelector('iframe.kinobox__iframe', { timeout: 20000 });
    await page.waitForTimeout(3000);
    report.before = await snapshot(page);
    report.checks.sources = await page.locator('.kinobox__menuItem').count();
    report.nativePlay = report.before.paused === false && report.before.readyState >= 2 ? { clicked: false, alreadyPlaying: true } : await clickNativePlay(page);
    report.checks.nativePlayClicked = report.nativePlay.clicked;
    const samples = [];
    const progressing = list => list.some((s, i) => i > 0 && !s.paused && !s.advertisementVisible &&
      s.readyState >= 2 && s.time > 2 && s.time > list[i - 1].time + .5 &&
      s.decodedFrames > list[i - 1].decodedFrames);
    for (let n = 0; n < 16; n++) {
      await page.waitForTimeout(1500);
      samples.push(await snapshot(page));
      if (progressing(samples)) break;
    }
    report.samples = samples;
    report.checks.playbackObserved = progressing(samples);
    if (!baseline) {
      await page.evaluate(() => { window.liveFrame = document.querySelector('#kr-player-slot iframe'); });
      if (report.checks.playbackObserved) {
        for (let i = 0; i < 10; i++) {
          if ((await snapshot(page)).time >= 6) break;
          await page.waitForTimeout(1000);
        }
      }
      await page.locator('[data-action="save-current"]').click();
      await page.locator('[data-action="saved"]').click();
      const before = await snapshot(page);
      await page.waitForTimeout(800);
      await page.locator('#kr-saved-items [data-film-id="689"]').click();
      await page.waitForFunction(() => !document.getElementById('kr-library').open);
      const after = await snapshot(page);
      report.checks.sameFrame = await page.evaluate(() => window.liveFrame === document.querySelector('#kr-player-slot iframe'));
      report.checks.libraryDuringPlayback = report.checks.playbackObserved && before.paused === false && after.time > before.time && after.decodedFrames > before.decodedFrames && report.checks.sameFrame;
      report.checks.libraryBefore = before;
      report.checks.libraryAfter = after;
      report.checks.status = await page.locator('#kr-player-status').innerText();
      report.checks.next = await page.locator('#kr-next-card').innerText();
      await page.locator('[data-action="continue"]').click();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('kr-library').open);
      report.checks.historyEscape = true;
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      if (report.checks.playbackObserved) {
        const seekBefore = await snapshot(page);
        const advanced = page.locator('[data-action="advanced"]');
        if (await advanced.isVisible() && await advanced.getAttribute('aria-expanded') === 'false') await advanced.click();
        const skip = page.locator('[data-command="skip"][data-value="10"]');
        if (await skip.isVisible() && await skip.isEnabled()) {
          for (let i = 0; i < 2; i++) {
            await skip.click();
            await page.waitForTimeout(1000);
          }
          const seekAfter = await snapshot(page);
          report.checks.liveSeek = { before: seekBefore.time, after: seekAfter.time, verified: seekAfter.time > seekBefore.time + 15 };
        }
        await page.locator('[data-action="continue"]').click();
        await page.waitForTimeout(1500);
        const saved = await worker.evaluate(async () => (await chrome.storage.local.get('kr-history-v2'))['kr-history-v2']?.['689'] || null);
        report.checks.savedPosition = saved?.position || 0;
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('kr-library').open);
        if (saved?.position >= 5) {
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForSelector('#kr-shell');
          await page.waitForSelector('#kr-player-slot iframe.kinobox__iframe');
          await page.waitForTimeout(3500);
          const persisted = await worker.evaluate(async () => (await chrome.storage.local.get('kr-history-v2'))['kr-history-v2']?.['689'] || null);
          report.checks.positionAfterReload = persisted?.position || 0;
          report.checks.reloadBefore = await snapshot(page);
          report.checks.reloadNative = await clickNativePlay(page, true);
          const resume = page.locator('[data-action="resume"]');
          const resumeTarget = persisted?.position || saved.position;
          const resumed = [];
          for (let i = 0; i < 18; i++) {
            if (await resume.isVisible() && await resume.isEnabled() && !report.checks.extensionResumeClicked) {
              await resume.click();
              report.checks.extensionResumeClicked = true;
            }
            await page.waitForTimeout(1000);
            resumed.push(await snapshot(page));
            const current = resumed.at(-1), previous = resumed.at(-2);
            if (previous && !current.paused && current.readyState >= 2 && current.time > previous.time + .5 &&
                current.decodedFrames > previous.decodedFrames && Math.abs(current.time - resumeTarget) <= 7 && !current.advertisementVisible) {
              report.checks.resumeVerified = true;
              break;
            }
          }
          report.checks.resumeVerified = report.checks.resumeVerified === true;
          report.checks.resumedPosition = resumed.at(-1);
          report.checks.resumeTarget = resumeTarget;
        }
      }
      // Verify an ordinary source change, including the no-bridge fallback.
      await page.locator('[data-action="sources"]').click();
      const choices = page.locator('.kr-source-choice');
      const active = await choices.evaluateAll(items => items.findIndex(e => e.getAttribute('aria-pressed') === 'true'));
      const alternative = active === 0 ? 1 : 0;
      if (await choices.count() > alternative) {
        await choices.nth(alternative).click();
        await page.waitForFunction(() => !/Подключаем плеер|Переключаем источник/.test(document.querySelector('#kr-player-status')?.textContent || ''), undefined, { timeout: 12000 }).catch(() => {});
        report.checks.alternativeSource = {
          active: await page.locator('#kr-player-slot .kinobox__menuItem--active').count(),
          host: safeHost(await page.locator('#kr-player-slot iframe').getAttribute('src')),
          status: await page.locator('#kr-player-status').innerText(),
          extraControlsVisible: await page.locator('[data-action="advanced"]').isVisible()
        };
        await page.locator('[data-action="sources"]').click();
        if (active >= 0) await choices.nth(active).click();
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(2500);
      }
      await page.locator('[data-action="saved"]').click();
      await page.screenshot({ path: path.join(output, 'live-library-' + version + '.png') });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('kr-library').open);
      const nextLink = page.locator('#kr-next-card a');
      const nextId = await nextLink.getAttribute('data-film-id');
      await page.evaluate(() => { window.nextCardFrame = document.querySelector('#kr-player-slot iframe'); });
      const nextOpened = context.waitForEvent('page', { timeout: 15000 });
      await nextLink.click();
      const nextPage = await nextOpened;
      await nextPage.waitForURL(new RegExp('/film/' + nextId + '/?$'), { timeout: 15000 });
      await nextPage.waitForSelector('#kr-current-title', { timeout: 15000 });
      report.checks.nextFilm = await nextPage.locator('#kr-current-title').innerText();
      await nextPage.close();
      report.checks.currentTabPreserved = /\/film\/689\/?$/.test(new URL(page.url()).pathname) &&
        await page.evaluate(() => window.nextCardFrame === document.querySelector('#kr-player-slot iframe'));
      await page.setViewportSize({ width: 390, height: 844 });
      report.checks.mobileWidth = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
      await page.screenshot({ path: path.join(output, 'live-playback-mobile-' + version + '.png') });
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, 'live-playback-' + (baseline ? 'baseline' : version) + '.png') });
  } catch (error) {
    report.failure = error.message.split('\n')[0];
    process.exitCode = 1;
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'live-playback-' + (baseline ? 'baseline' : version) + '.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.checks.playbackObserved && !process.exitCode) process.exitCode = 2;
    else if (!baseline && !process.exitCode && (!report.checks.libraryDuringPlayback || !report.checks.resumeVerified || !report.checks.currentTabPreserved)) process.exitCode = 3;
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
