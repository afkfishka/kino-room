// Isolated Chromium profile; never touches the user's installed browser/profile.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { chromium } = require('./playwright');
const extensionPath = process.env.KR_EXTENSION_PATH || path.resolve(__dirname, '..');
const outputPath = process.env.KR_TEST_ARTIFACTS || path.join(__dirname, 'artifacts');
fs.mkdirSync(outputPath, { recursive: true });

function contrast(foreground, background) {
  const luminance = color => {
    const channels = color.match(/\d+/g).slice(0, 3).map(Number).map(value => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}

const pageHtml = (movieId, title) => '<!doctype html><html lang="ru"><head><meta charset="UTF-8"><title>' +
  title + '</title><style>body{margin:0;overflow:hidden;font-family:Arial}.wrapper{height:565px}.kinobox{height:565px;position:relative}.kinobox__iframe{width:100%;height:100%;border:0}</style></head><body>' +
  '<div class="wrapper"><main><div class="kinobox" data-kinopoisk="' + movieId + '">' +
  '<div class="kinobox__iframeWrapper"><iframe class="kinobox__iframe" src="https://theatre.stravers.live/test"></iframe></div>' +
  '<div class="kinobox__menu">' +
  '<div class="kinobox__menuItem kinobox__menuItem--active" title="1 :: Основной (FHD)">Первый</div>' +
  '<div class="kinobox__menuItem" title="2 :: Запасной (HD)">Второй</div>' +
  '</div></div></main></div>' +
  '<script>document.querySelectorAll(".kinobox__menuItem").forEach((item,index)=>item.onclick=()=>{' +
  'document.querySelectorAll(".kinobox__menuItem").forEach(i=>i.classList.remove("kinobox__menuItem--active"));' +
  'item.classList.add("kinobox__menuItem--active");' +
  'setTimeout(()=>{document.querySelector("iframe").src=index?"https://another-provider.invalid/":"https://theatre.stravers.live/test"},150);' +
  '})</script></body></html>';

const iframeHtml = '<!doctype html><html lang="ru"><head><meta charset="UTF-8"><style>' +
  'html,body{margin:0;width:100%;height:100%;overflow:hidden}#allplay{position:relative;width:100%;height:100%;background:#000}' +
  '.allplay__video{position:absolute;inset:0;width:100%;height:100%;background:#000}' +
  '.allplay__control--overlaid{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;' +
  'align-items:center;justify-content:center;padding:0;width:68px;height:68px;border:0;border-radius:50%;background:#252525;color:#fff;transition:background-color .16s}' +
  '.allplay__control--overlaid svg{display:block;width:28px;height:28px;margin:0}' +
  '.allplay__control--overlaid:hover{background:#444}.allplay__control--overlaid:focus-visible{outline:2px solid white;outline-offset:3px}' +
  '.allplay__control--overlaid:disabled{opacity:.5}.allplay__control--overlaid[hidden],.allplay__control--overlaid.is-playing{display:none}' +
  '@media(max-width:340px){.allplay__control--overlaid{width:52px;height:52px}.allplay__control--overlaid svg{width:24px;height:24px}}' +
  '@media(prefers-reduced-motion:reduce){.allplay__control--overlaid{transition:none}}' +
  '</style></head><body><div id="allplay">' +
  '<video id="test-video" class="allplay__video" preload="auto" src="/fixture.mp4" controls></video>' +
  '<button type="button" class="allplay__control allplay__control--overlaid" aria-label="Play">' +
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7Z"/></svg></button></div>' +
  '<script>const video=document.querySelector("video"),button=document.querySelector("button");' +
  'button.onclick=()=>video.play();video.addEventListener("play",()=>button.classList.add("is-playing"));' +
  'video.addEventListener("pause",()=>button.classList.remove("is-playing"));</script></body></html>';

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-test-'));
  let context;
  const failures = [];
  try {
    context = await chromium.launchPersistentContext(tmp, {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
      args: ['--disable-extensions-except=' + extensionPath, '--load-extension=' + extensionPath]
    });
    await context.route('https://fixtyflux.cfd/**', route => {
      const id = new URL(route.request().url()).pathname.split('/')[2] || '689';
      if (id === '999999') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Источник недоступен</title><body>Исходная страница без плеера</body>' });
  const titles = { '688': 'Гарри Поттер и Тайная комната (2002)', '689': 'Гарри Поттер и философский камень (2001)', '322': 'Гарри Поттер и узник Азкабана (2004)', '777': 'Без названия' };
      const html = pageHtml(id, titles[id] || 'Фильм (2000)');
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: id === '999998' ? html.replace('/test"></iframe>', '/waiting"></iframe>') : html });
    });
    const mp4 = fs.readFileSync(path.join(__dirname, 'fixture.mp4'));
    await context.route('https://theatre.stravers.live/**', route => {
      if (route.request().url().endsWith('.mp4')) {
        const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = range ? Number(range[1]) : 0;
        const end = range && range[2] ? Math.min(Number(range[2]), mp4.length - 1) : mp4.length - 1;
        if (start >= mp4.length) {
          return route.fulfill({ status: 416, headers: { 'Content-Range': 'bytes */' + mp4.length } });
        }
        return route.fulfill({
          status: range ? 206 : 200,
          contentType: 'video/mp4',
          headers: {
            'Accept-Ranges': 'bytes',
            'Content-Range': 'bytes ' + start + '-' + end + '/' + mp4.length,
            'Content-Length': String(end - start + 1)
          },
          body: mp4.subarray(start, end + 1)
        });
      }
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: route.request().url().endsWith('/waiting')
        ? iframeHtml.replace('src="/fixture.mp4"', '') : iframeHtml });
    });
    await context.route('https://another-provider.invalid/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Запасной источник</p>' }));
    const page = await context.newPage();
    page.on('pageerror', error => failures.push(error.message));
    await page.goto('https://fixtyflux.cfd/film/688/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#kr-shell .kinobox__iframe', { timeout: 15000 });
    await page.evaluate(() => { window.fixtureFrame = document.querySelector('#kr-player-slot iframe'); });
    const sameFrame = () => page.evaluate(() => window.fixtureFrame === document.querySelector('#kr-player-slot iframe'));
    assert.match(await page.locator('#kr-current-title').innerText(), /Тайная комната/);
    const themePairs = await page.evaluate(() => {
      const shell = getComputedStyle(document.querySelector('#kr-shell'));
      const button = getComputedStyle(document.querySelector('.kr-action-primary'));
      const meta = getComputedStyle(document.querySelector('.kr-meta'));
      return [[shell.color, shell.backgroundColor], [meta.color, shell.backgroundColor],
        [button.color, button.backgroundColor]];
    });
    for (const pair of themePairs) assert.ok(contrast(...pair) >= 4.5, 'readable theme pair ' + pair.join(' / '));
    assert.equal(await page.locator('#kr-film-year').innerText(), '2002');
    assert.equal(await page.locator('#kr-film-tag').innerText(), 'Фэнтези');
    assert.match(await page.locator('#kr-title-poster img').getAttribute('src'), /iphone360_688\.jpg$/);
    assert.match(await page.locator('[data-action="sources"]').innerText(), /Основной \(FHD\)/);
    assert.match(await page.locator('#kr-next-card').innerText(), /узник Азкабана/);
    assert.equal(await page.locator('#kr-next-card a').getAttribute('target'), '_blank', 'next film opens separately so current playback remains available');
    assert.match(await page.locator('#kr-next-card a').getAttribute('rel'), /noopener noreferrer/);
    await page.locator('[data-action="recommend-more"]').click();
    assert.ok(await page.locator('#kr-recommend-cards .kr-film-card').count() > 6);
    const recommendedLink = page.locator('#kr-recommend-cards .kr-film-card').first();
    assert.equal(await recommendedLink.getAttribute('target'), '_blank', 'recommendations open in a new tab');
    assert.match(await recommendedLink.getAttribute('rel'), /noopener noreferrer/);
    const recommendedId = await recommendedLink.getAttribute('data-film-id');
    const recommendationOpened = context.waitForEvent('page');
    await recommendedLink.click();
    const recommendationPage = await recommendationOpened;
    recommendationPage.on('pageerror', error => failures.push(error.message));
    await recommendationPage.waitForURL(new RegExp('/film/' + recommendedId + '/?$'));
    await recommendationPage.waitForSelector('#kr-current-title');
    assert.ok(await sameFrame(), 'opening a recommendation leaves the current player iframe untouched');
    await recommendationPage.close();
    await page.locator('[data-action="recommend-more"]').click();
    assert.equal(await page.locator('#kr-recommend-cards .kr-film-card').count(), 6);
    await page.frameLocator('#kr-player-slot iframe').locator('#test-video').waitFor({ timeout: 15000 });
    const frame = page.frame({ url: 'https://theatre.stravers.live/test' });
    assert.ok(frame, 'iframe appeared');
    const overlayPlay = frame.locator('.allplay__control--overlaid');
    const overlayLayout = await overlayPlay.evaluate(button => {
      const icon = button.querySelector('svg');
      const buttonRect = button.getBoundingClientRect();
      const iconRect = icon.getBoundingClientRect();
      const style = getComputedStyle(button);
      return {
        display: style.display,
        padding: style.padding,
        justifyContent: style.justifyContent,
        alignItems: style.alignItems,
        iconMargin: getComputedStyle(icon).margin,
        iconPosition: getComputedStyle(icon).position,
        iconTransform: getComputedStyle(icon).transform,
        buttonCenter: buttonRect.left + buttonRect.width / 2,
        iconCenter: iconRect.left + iconRect.width / 2,
        buttonCenterY: buttonRect.top + buttonRect.height / 2,
        iconCenterY: iconRect.top + iconRect.height / 2,
        iconWidth: iconRect.width,
        iconHeight: iconRect.height,
        transform: style.transform
      };
    });
    assert.equal(overlayLayout.display, 'flex', 'overlay play button uses centered layout');
    assert.equal(overlayLayout.padding, '0px', 'overlay play button has no asymmetric padding');
    assert.equal(overlayLayout.justifyContent, 'center', 'overlay play button centers its icon horizontally');
    assert.equal(overlayLayout.alignItems, 'center', 'overlay play button centers its icon vertically');
    assert.equal(overlayLayout.iconMargin, '0px', 'overlay play icon has no offset margin');
    assert.equal(overlayLayout.iconWidth, 28, 'overlay play icon has a consistent size');
    assert.equal(overlayLayout.iconHeight, 28, 'overlay play icon has a consistent size');
    assert.ok(Math.abs(overlayLayout.buttonCenter - overlayLayout.iconCenter) < 0.5,
      'overlay play icon is centered in its circular button');
    assert.ok(Math.abs(overlayLayout.buttonCenterY - overlayLayout.iconCenterY) < 0.5,
      'overlay play icon is vertically centered in its circular button');
    assert.equal(await overlayPlay.evaluate(button => getComputedStyle(button).color), 'rgb(255, 255, 255)',
      'Play icon remains readable on the dark overlay');
    await overlayPlay.hover();
    await page.waitForTimeout(200);
    assert.equal(await overlayPlay.evaluate(button => getComputedStyle(button).transform), overlayLayout.transform,
      'hover does not override the provider transform used to center the button');
    await page.mouse.move(0, 0);
    await overlayPlay.focus();
    await frame.locator('body').press('Tab');
    await overlayPlay.focus();
    assert.ok(await overlayPlay.evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineWidth === '2px'),
      'keyboard focus is visible on the overlay');
    assert.ok(await overlayPlay.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const parent = button.closest('#allplay').getBoundingClientRect();
      return rect.width === rect.height && Math.abs(rect.left + rect.width / 2 - parent.left - parent.width / 2) < 1 &&
        Math.abs(rect.top + rect.height / 2 - parent.top - parent.height / 2) < 1;
    }), 'circular overlay is centered in the video');
    await overlayPlay.evaluate(button => { button.disabled = true; });
    assert.ok(await overlayPlay.isDisabled());
    assert.equal(await overlayPlay.evaluate(button => getComputedStyle(button).opacity), '0.5');
    await overlayPlay.evaluate(button => { button.disabled = false; });
    await overlayPlay.evaluate(button => button.classList.add('is-playing'));
    assert.ok(await overlayPlay.isHidden(), 'provider can hide the overlay during playback');
    await overlayPlay.evaluate(button => { button.classList.remove('is-playing'); button.hidden = true; });
    assert.ok(await overlayPlay.isHidden(), 'provider can hide the overlay using the hidden attribute');
    await overlayPlay.evaluate(button => { button.hidden = false; });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await overlayPlay.evaluate(button => getComputedStyle(button).transitionDuration), '0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => /Позиция сохраняется|Сохранённая позиция защищена/.test(document.querySelector('#kr-player-status')?.textContent || ''));
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('3:00'));
    assert.ok(!(await page.locator('#kr-seek').isVisible()), 'native controls do not duplicate timeline by default');
    await page.locator('[data-action="advanced"]').click();
    assert.ok(await page.locator('#kr-seek').isVisible(), 'additional controls can be expanded');
    await page.locator('[data-action="save-current"]').click();
    assert.equal(await page.locator('#kr-saved-count').innerText(), '1', 'save to watch later');

    await frame.evaluate(() => { document.querySelector('video').currentTime = 88; });
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('1:28'));
    await page.locator('[data-command="skip"][data-value="10"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('1:38'));
    await page.locator('#kr-speed').selectOption('1.5');
    await frame.waitForFunction(() => document.querySelector('video').playbackRate === 1.5);
    await page.waitForFunction(() => document.querySelector('#kr-stat-total')?.textContent === '1');
    const library = page.locator('#kr-library');
    const closeLibrary = async () => {
      await page.locator('[data-action="close-library"]').click();
      await page.waitForFunction(() => !document.querySelector('#kr-library').open);
    };
    assert.ok(await page.locator('[data-action="continue"]').isVisible(), 'top navigation exposes Continue');
    await page.locator('[data-action="continue"]').click();
    assert.ok(await library.evaluate(d => d.open), 'Continue opens');
    assert.equal(new URL(page.url()).hash, '#kr-continue');
    assert.equal(await page.locator('#kr-continue-count').innerText(), '1');
    assert.equal(await page.locator('#kr-continue-cards .kr-film-card').count(), 1, 'Continue excludes completed records');
    assert.match(await page.locator('#kr-continue-cards').innerText(), /Продолжить с 01:38/);
    assert.equal(await page.locator('#kr-tab-continue').getAttribute('tabindex'), '0');
    assert.equal(await page.locator('#kr-tab-history').getAttribute('tabindex'), '-1');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-continue', 'Tab reaches the selected library tab');
    const focusStyle = await page.locator('#kr-tab-continue').evaluate(element => ({
      visible: element.matches(':focus-visible'), outline: getComputedStyle(element).outlineWidth
    }));
    assert.deepEqual(focusStyle, { visible: true, outline: '2px' }, 'keyboard focus is visibly outlined');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-history');
    assert.equal(await page.locator('#kr-tab-history').getAttribute('aria-selected'), 'true');
    assert.equal(new URL(page.url()).hash, '#kr-history');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-saved');
    assert.equal(await page.locator('#kr-tab-saved').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-continue');
    assert.equal(await page.locator('#kr-tab-continue').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-saved', 'left arrow wraps to the last tab');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'kr-tab-continue', 'right arrow wraps to the first tab');
    await page.locator('[data-library-view="history"]').click();
    assert.ok(await library.evaluate(d => d.open), 'full history remains available');
    await page.locator('#kr-library-search').fill('нет такого фильма');
    assert.equal(await page.locator('#kr-history-cards .kr-empty').count(), 1);
    await page.locator('#kr-library-search').fill('');
    await page.locator('#kr-history-cards [data-film-id="688"]').click();
    await page.waitForFunction(() => !document.querySelector('#kr-library').open);
    assert.ok(await sameFrame(), 'current film card returns without reloading iframe');
    await page.locator('[data-action="saved"]').click();
    assert.ok(await library.evaluate(d => d.open));
    await page.locator('[data-library-view="history"]').click();
    assert.equal(new URL(page.url()).hash, '#kr-history');
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => !document.querySelector('#kr-library').open);
    await page.evaluate(() => history.forward());
    await page.waitForFunction(() => document.querySelector('#kr-library').open);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#kr-library').open);
    assert.ok(await sameFrame(), 'Back/Forward/Escape do not reload iframe');
    await page.locator('[data-action="theater"]').click();
    assert.ok(await page.locator('#kr-shell').evaluate(e => e.classList.contains('kr-theater')));
    await page.locator('[data-action="theater"]').click();
    assert.ok(await sameFrame());
    await page.locator('[data-action="continue"]').click();
    await page.screenshot({ path: path.join(outputPath, 'library-desktop.png'), fullPage: false });
    await closeLibrary();
    await page.locator('[data-action="advanced"]').click();

    await page.waitForFunction(() => document.querySelector('#kr-toast')?.hidden, undefined, { timeout: 5000 });
    await page.screenshot({ path: path.join(outputPath, 'desktop.png'), fullPage: false });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#kr-shell');
    await page.waitForFunction(() => document.querySelector('#kr-saved-count')?.textContent === '1');
    await page.waitForFunction(() => document.querySelector('#kr-stat-total')?.textContent === '1');
    await page.waitForFunction(() => document.querySelector('#kr-resume')?.hidden === false);
    assert.match(await page.locator('#kr-resume-details').innerText(), /1:38/);
    await page.screenshot({ path: path.join(outputPath, 'resume.png'), fullPage: false });
    const resumedFrame = page.frame({ url: 'https://theatre.stravers.live/test' });
    await resumedFrame.evaluate(() => { document.querySelector('video').currentTime = 6; });
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('00:06'));
    await page.locator('[data-action="resume"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('1:38'));
    await page.waitForFunction(() => document.querySelector('#kr-resume').hidden);

    await page.locator('[data-action="sources"]').click();
    assert.equal(await page.locator('.kr-source-choice').count(), 2);
    await page.locator('.kr-source-choice').nth(1).click();
    assert.ok(await page.locator('[data-command="toggle"]').isDisabled(), 'commands disabled during switching');
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent?.includes('Управление внутри плеера'), undefined, { timeout: 8000 });
    assert.match(await page.locator('[data-action="sources"]').innerText(), /Запасной \(HD\)/);
    await page.locator('[data-action="sources"]').click();
    await page.locator('.kr-source-choice').first().click();
    await page.waitForFunction(() => /Позиция сохраняется|Сохранённая позиция защищена/.test(document.querySelector('#kr-player-status')?.textContent || ''));
    assert.match(await page.locator('[data-action="sources"]').innerText(), /Основной \(FHD\)/);
    await page.waitForFunction(() => !document.querySelector('#kr-resume').hidden);
    await page.locator('[data-action="resume"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent?.includes('1:38'));

    await page.locator('[data-action="continue"]').click();
    await page.locator('[data-library-view="history"]').click();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('[data-action="export"]').click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'kino-room-collection.json');
    const downloadPath = await download.path();
    const exported = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));
    assert.equal(exported.saved['688'].id, '688');
    assert.ok(exported.history['688'].position >= 98);
    await closeLibrary();

    for (const [width, height] of [[1920,1080],[1280,900],[768,900],[390,844],[360,800],[320,800]]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        elements: [...document.querySelectorAll('#kr-shell *')].map(element => ({
          name: element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') + (element.className && typeof element.className === 'string' ? '.' + element.className.trim().replace(/\s+/g, '.') : ''),
          right: Math.round(element.getBoundingClientRect().right)
        })).filter(item => item.right > window.innerWidth + 2).slice(0, 8)
      }));
      assert.ok(overflow.scrollWidth <= overflow.innerWidth + 2, 'no horizontal overflow at ' + width + ': ' + JSON.stringify(overflow));
      if (width === 320) {
        assert.equal(await page.locator('[data-action="watch"]').getAttribute('aria-label'), 'К просмотру');
        assert.equal(await page.locator('[data-action="continue"]').getAttribute('aria-label'), 'Продолжить просмотр');
        assert.equal(await page.locator('[data-action="saved"]').getAttribute('aria-label'), 'Мой список');
        assert.ok(await page.locator('.kr-source-button svg').evaluate(svg => svg.getBoundingClientRect().width >= 16),
          'source icon retains its width on a narrow screen');
        const narrowPlay = page.frameLocator('#kr-player-slot iframe').locator('.allplay__control--overlaid');
        assert.equal(await narrowPlay.evaluate(button => button.getBoundingClientRect().width), 52,
          'compact video overlay does not crowd the native controls');
        const source = page.locator('.kr-source-button');
        assert.ok(await source.locator('.kr-source-label').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await source.click();
        await page.locator('.kr-source-choice').first().focus();
        await page.evaluate(() => {
          const item = document.querySelector('.kinobox__menuItem--active');
          item.title = '1 :: ' + 'Длинное название источника '.repeat(3);
        });
        await page.keyboard.press('Escape');
        await source.click();
        assert.ok(await source.locator('.kr-source-label').evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1));
        assert.ok(await page.locator('.kr-source-choice small').first().evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await page.evaluate(() => { document.querySelector('.kinobox__menuItem--active').title = '1 :: Основной (FHD)'; });
        await page.keyboard.press('Escape');
        await source.click();
        await page.screenshot({ path: path.join(outputPath, 'sources-320.png'), fullPage: false });
        assert.ok(await page.locator('#kr-source-list').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await page.keyboard.press('Escape');
        await page.locator('[data-action="advanced"]').click();
        const controlLayout = await page.locator('.kr-controls').evaluate(root => {
          const box = root.getBoundingClientRect();
          return [...root.querySelectorAll('button,select')].filter(e => e.getClientRects().length).every(e => {
            const r = e.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.left >= box.left - 1 && r.right <= box.right + 1;
          }) && root.scrollWidth <= root.clientWidth + 1;
        });
        assert.ok(controlLayout, 'expanded controls fit and keep 44px targets at 320px');
        await page.screenshot({ path: path.join(outputPath, 'advanced-320.png'), fullPage: false });
        await page.locator('[data-action="advanced"]').click();
      }
      if (width <= 390) {
        assert.equal(await page.locator('.kr-nav-label:visible').count(), 3, 'all navigation labels remain visible at ' + width);
        assert.ok(await page.locator('.kr-nav').evaluate(nav => nav.scrollWidth <= nav.clientWidth + 1));
      }
      if (width === 390) {
        await page.locator('#kr-toast').evaluate(element => {
          element.textContent = 'Проверка уведомления';
          element.hidden = false;
        });
        const toastLayout = await page.evaluate(() => {
          const toast = document.querySelector('#kr-toast');
          const actions = document.querySelector('.kr-watch-actions');
          const tools = document.querySelector('.kr-watch-tools');
          return {
            position: getComputedStyle(toast).position,
            insideActions: actions.contains(toast),
            toastBottom: toast.getBoundingClientRect().bottom,
            actionsBottom: actions.getBoundingClientRect().bottom,
            toolsTop: tools.getBoundingClientRect().top
          };
        });
        assert.equal(toastLayout.position, 'static', 'watch notification stays in normal document flow');
        assert.ok(toastLayout.insideActions, 'watch notification is grouped with watch actions');
        assert.ok(toastLayout.toastBottom <= toastLayout.toolsTop + 1 && toastLayout.actionsBottom <= toastLayout.toolsTop + 1,
          'watch notification does not overlap the next section at 390 px');
        await page.locator('#kr-toast').evaluate(element => { element.hidden = true; });
      }
      await page.screenshot({ path: path.join(outputPath, 'watch-' + width + '.png'), fullPage: false });
      await page.locator('[data-action="saved"]').click();
      assert.ok(await library.evaluate(d => d.open && d.getBoundingClientRect().right <= innerWidth));
      assert.ok(await page.locator('.kr-library-tabs').evaluate(tabs => tabs.scrollWidth <= tabs.clientWidth + 1),
        'all library tabs fit without horizontal scrolling at ' + width);
      assert.ok(await page.locator('.kr-saved-item > button').evaluate(button => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44;
      }), 'remove saved action has a 44px target');
      await page.screenshot({ path: path.join(outputPath, 'library-' + width + '.png'), fullPage: false });
      await closeLibrary();
    }

    await page.locator('[data-action="continue"]').click();
    await page.locator('[data-library-view="history"]').click();
    await page.locator('#kr-history-filter').selectOption('completed');
    assert.equal(await page.locator('#kr-history-cards .kr-empty').count(), 1);
    await page.locator('#kr-history-filter').selectOption('all');

    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="clear-history"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-stat-total')?.textContent === '0');
    await page.locator('#kr-import-file').setInputFiles({
      name: 'collection.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(exported))
    });
    await page.waitForFunction(() => document.querySelector('#kr-stat-total')?.textContent === '1');
    assert.equal(await page.locator('#kr-saved-count').innerText(), '1', 'import keeps watch later');
    await closeLibrary();
    await page.locator('[data-action="mark-current"]').click();
    await page.locator('[data-action="continue"]').click();
    assert.equal(await page.locator('#kr-continue-cards .kr-empty').count(), 1, 'completed title leaves Continue');
    await page.locator('[data-library-view="history"]').click();
    await page.locator('#kr-history-filter').selectOption('completed');
    assert.equal(await page.locator('#kr-history-cards [data-film-id="688"]').count(), 1);
    await closeLibrary();
    await page.locator('[data-action="mark-current"]').click();

    // Both tabs can write their own records without replacing the other tab's collection.
    const other = await context.newPage();
    other.on('pageerror', error => failures.push(error.message));
    await other.goto('https://fixtyflux.cfd/film/689/', { waitUntil: 'domcontentloaded' });
    await other.waitForFunction(() => document.querySelector('#kr-saved-count')?.textContent === '1');
    await other.locator('[data-action="save-current"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-saved-count')?.textContent === '2');
    await other.locator('[data-action="mark-current"]').click();
    await page.waitForFunction(() => document.querySelector('#kr-stat-total')?.textContent === '2');
    await other.close();

    await page.locator('[data-action="continue"]').click();
    assert.equal(await page.locator('#kr-continue-count').innerText(), '1', 'completed title is not in Continue');
    assert.deepEqual(await page.locator('#kr-continue-cards [data-film-id]').evaluateAll(items => items.map(item => item.dataset.filmId)), ['688']);
    await page.locator('[data-library-view="history"]').click();
    await page.locator('#kr-history-filter').selectOption('all');
    assert.equal(await page.locator('#kr-history-cards .kr-film-card').count(), 2, 'History retains completed and unfinished titles');
    await closeLibrary();

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    popup.on('pageerror', error => failures.push(error.message));
    await popup.goto(new URL('/popup.html', worker.url()).href);
    await popup.waitForFunction(() => document.querySelector('#history-count')?.textContent === '2');
    const popupPairs = await popup.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return [root.color, getComputedStyle(document.querySelector('nav button:not([aria-selected="true"])')).color,
        getComputedStyle(document.querySelector('.resume')).color].map(color => [color, root.backgroundColor]);
    });
    for (const pair of popupPairs) assert.ok(contrast(...pair) >= 4.5, 'readable popup theme pair ' + pair.join(' / '));
    assert.equal(await popup.locator('[data-view]').count(), 3, 'popup exposes Continue, History and Watch Later');
    assert.equal(await popup.locator('#continue-count').innerText(), '1');
    assert.equal(await popup.locator('#history-count').innerText(), '2');
    assert.equal(await popup.locator('#saved-count').innerText(), '2');
    assert.equal(await popup.locator('.entry').count(), 1, 'popup opens on unfinished titles');
    assert.match(await popup.locator('.entry').innerText(), /Продолжить с 01:38/);
    assert.equal(await popup.locator('#tab-continue').getAttribute('aria-selected'), 'true');
    assert.equal(await popup.locator('#tab-continue').getAttribute('tabindex'), '0');
    assert.equal(await popup.locator('#tab-history').getAttribute('tabindex'), '-1');
    assert.ok(await popup.locator('nav').evaluate(nav => nav.scrollWidth <= nav.clientWidth),
      'popup tabs fit their container');
    await popup.locator('.entry').focus();
    const focusedEntry = await popup.locator('.entry').elementHandle();
    await worker.evaluate(async () => {
      const data = await chrome.storage.local.get('kr-saved-v2');
      data['kr-saved-v2']['688'].addedAt += 1;
      await chrome.storage.local.set(data);
    });
    await popup.waitForFunction(entry => !entry.isConnected, focusedEntry);
    assert.equal(await popup.evaluate(() => document.activeElement.dataset.filmId), '688',
      'storage updates preserve focus on the same film');
    await popup.screenshot({ path: path.join(outputPath, 'popup-continue.png'), fullPage: true });
    await popup.locator('#tab-continue').focus();
    await popup.keyboard.press('ArrowRight');
    assert.equal(await popup.locator('#tab-history').getAttribute('aria-selected'), 'true', 'arrow keys change popup tab');
    assert.equal(await popup.evaluate(() => document.activeElement.id), 'tab-history');
    await popup.keyboard.press('End');
    assert.equal(await popup.evaluate(() => document.activeElement.id), 'tab-saved');
    assert.equal(await popup.locator('#tab-saved').getAttribute('aria-selected'), 'true');
    await popup.keyboard.press('Home');
    assert.equal(await popup.evaluate(() => document.activeElement.id), 'tab-continue');
    await popup.keyboard.press('ArrowRight');
    assert.equal(await popup.locator('.entry').count(), 2, 'History includes completed and unfinished titles');
    await popup.screenshot({ path: path.join(outputPath, 'popup-history.png'), fullPage: true });
    await popup.locator('[data-view="saved"]').click();
    assert.equal(await popup.locator('.entry').count(), 2);
    await popup.locator('#search').fill('Тайная комната');
    assert.equal(await popup.locator('.entry').count(), 1);
    assert.equal(await popup.locator('.entry').getAttribute('target'), '_blank');
    assert.match(await popup.locator('.entry').getAttribute('href'), /\/film\/688\/$/);
    await popup.locator('#search').fill('');
    await popup.screenshot({ path: path.join(outputPath, 'popup-saved.png'), fullPage: true });
    await popup.locator('[data-view="continue"]').click();
    await popup.screenshot({ path: path.join(outputPath, 'popup.png'), fullPage: true });
    await popup.setViewportSize({ width: 320, height: 640 });
    assert.ok(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const [options] = await Promise.all([context.waitForEvent('page'), popup.getByRole('link', { name: 'Настройки' }).click()]);
    await options.waitForLoadState('domcontentloaded');
    await options.locator('#theater').check();
    await options.locator('#advanced').check();
    await options.locator('button[type="submit"]').click();
    await options.waitForFunction(() => document.getElementById('status').textContent === 'Настройки сохранены');
    await options.reload();
    await options.waitForFunction(() => !document.getElementById('theater').disabled);
    assert.ok(await options.locator('#theater').isChecked());
    assert.ok(await options.locator('#advanced').isChecked());
    await options.screenshot({ path: path.join(outputPath, 'settings.png') });
    await options.setViewportSize({ width: 320, height: 800 });
    assert.ok(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await options.screenshot({ path: path.join(outputPath, 'settings-320.png') });
    const configured = await context.newPage();
    await configured.goto('https://fixtyflux.cfd/film/688/');
    await configured.waitForFunction(() => document.getElementById('kr-shell')?.classList.contains('kr-theater') &&
      document.querySelector('.kr-player-card')?.classList.contains('kr-advanced-controls'));
    await configured.close();
    await options.locator('#theater').uncheck();
    await options.locator('#advanced').uncheck();
    await options.locator('button[type="submit"]').click();
    await options.waitForFunction(() => document.getElementById('status').textContent === 'Настройки сохранены');
    await options.close();
    await popup.close();

    // A movie opened from the library goes back to the prior watch screen, not its modal.
    await page.locator('[data-action="saved"]').click();
    await page.locator('#kr-saved-items [data-film-id="689"]').click();
    await page.waitForURL('**/film/689/');
    await page.waitForSelector('#kr-current-title');
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/film/688/');
    await page.waitForSelector('#kr-current-title');
    assert.ok(!(await library.evaluate(d => d.open)), 'Back to watch screen after another film');

    await page.locator('[data-action="original"]').click();
    await page.waitForSelector('#kr-restore');
    await page.locator('#kr-restore').click();
    await page.waitForSelector('#kr-player-slot iframe');
    assert.ok(await page.locator('#kr-shell').isVisible(), 'return from original site');

    await page.waitForFunction(() => /Позиция сохраняется|Сохранённая позиция защищена/.test(document.querySelector('#kr-player-status')?.textContent || ''));
    let activeFrame = page.frame({ url: 'https://theatre.stravers.live/test' });
    await activeFrame.waitForFunction(() => document.querySelector('video')?.seekable.length > 0);
    if (await page.locator('#kr-resume').isVisible()) {
      await page.locator('[data-action="start-over"]').click();
      await page.waitForFunction(() => document.querySelector('#kr-resume').hidden);
    }
    await activeFrame.evaluate(() => {
      const video = document.querySelector('video');
      video.muted = true;
      video.currentTime = 20;
    });
    const activeOverlay = activeFrame.locator('.allplay__control--overlaid');
    await activeOverlay.click();
    await activeFrame.waitForFunction(() => document.querySelector('video').currentTime > 20.25);
    await activeOverlay.waitFor({ state: 'hidden' });
    const playingAt = await activeFrame.evaluate(() => document.querySelector('video').currentTime);
    await page.evaluate(() => { window.fixtureFrame = document.querySelector('#kr-player-slot iframe'); });
    await page.locator('[data-action="continue"]').click();
    await activeFrame.waitForFunction(time => document.querySelector('video').currentTime > time + .5, playingAt);
    await closeLibrary();
    assert.ok(await sameFrame(), 'real playback survives opening and closing library');
    assert.equal(await activeFrame.evaluate(() => document.querySelector('video').paused), false);
    await page.evaluate(() => {
      const duplicate = document.createElement('div');
      duplicate.className = 'kinobox';
      duplicate.id = 'duplicate-test-player';
      duplicate.innerHTML = '<iframe class="kinobox__iframe" src="about:blank"></iframe><div class="kinobox__menuItem">Дубликат</div>';
      document.body.append(duplicate);
    });
    await activeFrame.waitForFunction(time => document.querySelector('video').currentTime > time + 1, playingAt);
    assert.ok(await sameFrame(), 'duplicate site container cannot replace active iframe');
    await page.locator('[data-action="sources"]').click();
    assert.equal(await page.locator('.kr-source-choice').count(), 2, 'sources belong to active player only');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('duplicate-test-player').remove());
    await activeFrame.evaluate(() => document.querySelector('video').pause());
    await activeOverlay.waitFor({ state: 'visible' });

    await page.locator('[data-action="sources"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#kr-source-list').isVisible(), false);
    assert.ok(await page.locator('[data-action="sources"]').evaluate(e => e === document.activeElement));
    const beforeStale = await page.locator('#kr-timing').innerText();
    await activeFrame.evaluate(() => parent.postMessage({
      channel: 'kino-room-player-v1', connection: '00000000-0000-0000-0000-000000000000',
      type: 'state', data: { time: 999, duration: 9999, paused: true }
    }, 'https://fixtyflux.cfd'));
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#kr-timing').innerText(), beforeStale, 'stale connection cannot alter timing');

    // Error and element replacement must not leave the old controls active.
    await activeFrame.evaluate(() => {
      const video = document.querySelector('video');
      video.src = 'data:video/mp4,invalid';
      video.load();
    });
    await page.waitForFunction(() => document.querySelector('#kr-player-status').textContent.includes('Ошибка воспроизведения'));
    assert.ok(await page.locator('[data-command="toggle"]').isDisabled());
    await activeFrame.evaluate(() => {
      const old = document.querySelector('video');
      const replacement = old.cloneNode(false);
      replacement.src = '/fixture.mp4';
      old.replaceWith(replacement);
    });
    await page.waitForFunction(() => document.querySelector('#kr-timing').textContent.includes('3:00'));

    // A direct library hash (no previous watch history entry) must close in place.
    await page.goto('https://fixtyflux.cfd/film/688/#kr-history');
    await page.waitForFunction(() => document.querySelector('#kr-library')?.open);
    await closeLibrary();
    assert.equal(new URL(page.url()).pathname, '/film/688/');
    assert.equal(new URL(page.url()).hash, '');
    await page.goto('https://fixtyflux.cfd/film/999999/');
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('Плеер не найден'));
    await page.locator('[data-action="original"]').click();
    await page.locator('#kr-restore').click();
    assert.ok(await page.locator('#kr-shell').isVisible(), 'missing player has a reversible fallback');

    // Missing metadata and a source with a different duration must preserve old progress.
    await worker.evaluate(async () => {
      const result = await chrome.storage.local.get('kr-history-v2');
      const history = result['kr-history-v2'] || {};
      history['999998'] = { id: '999998', title: 'Другая версия фильма', type: 'film',
        position: 87, duration: 3600, completed: false, seenAt: Date.now() };
      await chrome.storage.local.set({ 'kr-history-v2': history });
    });
    await page.goto('https://fixtyflux.cfd/film/999998/');
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('Ожидаем видео'));
    assert.ok(await page.locator('[data-command="toggle"]').isDisabled());
    assert.ok(!(await page.locator('[data-action="advanced"]').isVisible()));
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('Видео ещё не загрузилось'), undefined, { timeout: 18000 });
    const waitingFrame = page.frame({ url: 'https://theatre.stravers.live/waiting' });
    await waitingFrame.evaluate(() => { document.querySelector('video').src = '/fixture.mp4'; });
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('позиция защищена'));
    await page.waitForFunction(() => !document.getElementById('kr-resume').hidden);
    assert.ok(await page.locator('[data-action="resume"]').isDisabled(), 'different duration cannot resume blindly');
    assert.ok(await page.locator('[data-action="new-position"]').isVisible());
    await waitingFrame.evaluate(() => { document.querySelector('video').currentTime = 20; });
    await page.waitForFunction(() => document.querySelector('#kr-timing')?.textContent.includes('00:20'));
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('kr-history-v2'))['kr-history-v2']['999998'].position), 87);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-action="new-position"]').click();
    await page.waitForFunction(() => document.getElementById('kr-resume').hidden);
    for (let attempt = 0; attempt < 20; attempt++) {
      const position = await worker.evaluate(async () => (await chrome.storage.local.get('kr-history-v2'))['kr-history-v2']['999998'].position);
      if (position === 20) break;
      if (attempt === 19) assert.equal(position, 20, 'explicit replacement persists new position');
      await page.waitForTimeout(100);
    }

    await waitingFrame.evaluate(async () => {
      const extra = document.createElement('video');
      extra.id = 'other-video';
      extra.muted = true;
      extra.src = '/fixture.mp4';
      extra.style.cssText = 'position:fixed;top:0;left:0;width:64px;height:64px';
      document.body.append(extra);
      await extra.play();
    });
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('Плеер занят сторонним содержимым'));
    assert.ok(await page.locator('[data-command="toggle"]').isDisabled(), 'other playing media cannot be controlled as the movie');
    await waitingFrame.evaluate(() => { const extra = document.getElementById('other-video'); extra.pause(); extra.remove(); });
    await page.waitForFunction(() => document.querySelector('#kr-player-status')?.textContent.includes('Позиция сохраняется'));

    await worker.evaluate(async () => {
      const result = await chrome.storage.local.get(['kr-history-v2', 'kr-saved-v2']);
      const history = result['kr-history-v2'] || {};
      const saved = result['kr-saved-v2'] || {};
      history['777'] = { id: '777', title: 'Без названия', type: 'film', year: null,
        position: 87, duration: 180, completed: false, manualCompleted: false, seenAt: 123456 };
      saved['777'] = { id: '777', title: 'Без названия', type: 'film', year: null, addedAt: 654321 };
      await chrome.storage.local.set({ 'kr-history-v2': history, 'kr-saved-v2': saved });
    });
    const metadataPage = await context.newPage();
    await metadataPage.route('https://st.kp.yandex.net/images/film_iphone/iphone360_777.jpg', route => route.abort());
    await metadataPage.goto('https://fixtyflux.cfd/film/777/');
    await metadataPage.waitForSelector('#kr-shell .kinobox__iframe');
    assert.equal(await metadataPage.locator('#kr-current-title').innerText(), 'Без названия');
    assert.ok(await metadataPage.locator('#kr-film-year').isHidden(), 'unknown year is hidden rather than shown as a placeholder');
    assert.ok(await metadataPage.locator('#kr-film-tag').isHidden(), 'unknown genre is omitted');
    assert.equal(await metadataPage.locator('#kr-film-type').innerText(), 'Фильм');
    assert.equal(await metadataPage.locator('#kr-title-poster .kr-title-poster-fallback').innerText(), 'БН');
    await metadataPage.evaluate(() => {
      const openGraph = document.createElement('meta');
      openGraph.setAttribute('property', 'og:title');
      openGraph.content = 'Без названия';
      document.head.append(openGraph);
      document.title = 'Менталист (2008)';
    });
    await metadataPage.waitForFunction(() => document.querySelector('#kr-current-title')?.textContent === 'Менталист' &&
      document.querySelector('#kr-film-year')?.textContent === '2008');
    assert.equal(await metadataPage.locator('#kr-title-poster .kr-title-poster-fallback').innerText(), 'М');
    let updatedMetadata = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      updatedMetadata = await worker.evaluate(async () => {
        const result = await chrome.storage.local.get(['kr-history-v2', 'kr-saved-v2']);
        return { history: result['kr-history-v2']['777'], saved: result['kr-saved-v2']['777'] };
      });
      if (updatedMetadata.history.title === 'Менталист' && updatedMetadata.history.year === 2008 &&
          updatedMetadata.saved.title === 'Менталист' && updatedMetadata.saved.year === 2008) break;
      if (attempt === 19) assert.equal(updatedMetadata.history.year, 2008, 'late title metadata is persisted');
      await metadataPage.waitForTimeout(100);
    }
    assert.equal(updatedMetadata.history.position, 87, 'metadata update preserves saved playback position');
    assert.equal(updatedMetadata.history.seenAt, 123456, 'metadata update preserves history timestamp');
    assert.equal(updatedMetadata.history.completed, false, 'metadata update preserves completion state');
    assert.equal(updatedMetadata.saved.addedAt, 654321, 'metadata update preserves Watch Later timestamp');
    await metadataPage.close();
    assert.deepEqual(failures, [], 'no page exceptions');
    console.log('PASS: actual local playback, navigation, same iframe, current film, Back/Forward/Escape, theater, search/filter, resume race, source recovery, stale messages, media error/replacement, missing player, export/import, multi-tab, original-site recovery, 320/360/390/768/1280/1920 layouts');
    console.log('SCREENSHOTS: ' + path.join(outputPath, 'desktop.png') + ', ' + path.join(outputPath, 'mobile.png'));
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch(error => {
  const detail = (error.stack || error.message || String(error)).slice(0, 1800)
    .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
  console.error(error.stack || error);
  if (process.env.GITHUB_ACTIONS === 'true') console.log('::error title=Kino Room extension integration test::' + detail);
  process.exitCode = 1;
});
