'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('./playwright');
const extensionPath = process.env.KR_EXTENSION_PATH || path.resolve(__dirname, '..');
const output = process.env.KR_TEST_ARTIFACTS || path.join(__dirname, 'artifacts');
fs.mkdirSync(output, { recursive: true });

// Two provider layouts: an ordinary flex button and an SVG positioned by its own CSS.
const fixture = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;font:16px Arial}
#allplay{position:relative;width:100%;height:100%;background:#000}
.allplay__controls{position:absolute;bottom:0;left:0;right:0;height:36px;padding:4px;box-sizing:border-box;background:#242424;color:white}
.allplay__control--overlaid{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;width:76px;height:76px;padding:0;border:0;border-radius:50%;background:#252525;color:white;transition:opacity .1s}
.allplay__control--overlaid svg{display:block;width:32px;height:32px}
.absolute .allplay__control--overlaid{display:block;width:64px;height:64px}
.absolute .allplay__control--overlaid svg{position:absolute;left:16px;top:16px}
.allplay__control--overlaid:hover{background:#444}
.allplay__control--overlaid:focus-visible{outline:2px solid white;outline-offset:3px}
.allplay__control--overlaid:disabled{opacity:.35}
.allplay__control--overlaid[hidden],.allplay__control--overlaid.is-playing{display:none}
@media(max-width:340px){.allplay__control--overlaid{width:48px;height:48px}.allplay__control--overlaid svg{width:24px;height:24px}.absolute .allplay__control--overlaid{width:48px;height:48px}.absolute .allplay__control--overlaid svg{left:12px;top:12px}}
</style><div id="allplay"><button class="allplay__control allplay__control--overlaid" aria-label="Play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button><div class="allplay__controls">00:00</div></div>
<script>document.getElementById('allplay').className=new URL(location.href).searchParams.get('layout');</script>`;

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-style-'));
  let context;
  const differences = [];
  try {
    context = await chromium.launchPersistentContext(tmp, {
      channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + extensionPath, '--load-extension=' + extensionPath]
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'fixture.invalid') {
        const layout = url.searchParams.get('layout');
        return route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><iframe id="native" style="display:block;width:100%;height:220px;border:0" src="https://native-player.invalid/?layout=' + layout + '"></iframe><iframe id="extension" style="display:block;width:100%;height:220px;border:0" src="https://theatre.stravers.live/?layout=' + layout + '"></iframe>' });
      }
      if (['native-player.invalid', 'theatre.stravers.live'].includes(url.hostname))
        return route.fulfill({ contentType: 'text/html', body: fixture });
      return route.abort();
    });
    const page = await context.newPage();
    const snapshot = locator => locator.evaluate(button => {
      const rect = element => {
        const r = element.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      };
      const style = element => {
        const s = getComputedStyle(element);
        return [s.display, s.position, s.transform, s.padding, s.margin, s.borderRadius,
          s.backgroundColor, s.color, s.opacity, s.visibility, s.outlineWidth, s.fontFamily];
      };
      const icon = button.querySelector('svg');
      const controls = document.querySelector('.allplay__controls');
      return { button: rect(button), icon: rect(icon), controls: rect(controls),
        buttonStyle: style(button), iconStyle: style(icon), controlsStyle: style(controls) };
    });
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 440 });
      for (const layout of ['flex', 'absolute']) {
        await page.goto('https://fixture.invalid/?layout=' + layout);
        const native = page.frameLocator('#native').locator('button[aria-label="Play"]');
        const extension = page.frameLocator('#extension').locator('button[aria-label="Play"]');
        await extension.waitFor();
        await page.frameLocator('#extension').locator('html[data-kr-bridge="1"]').waitFor({ state: 'attached' });
        const compare = async state => {
          const a = await snapshot(native), b = await snapshot(extension);
          if (JSON.stringify(a) !== JSON.stringify(b)) differences.push({ width, layout, state, native: a, extension: b });
        };
        await compare('default');
        await page.screenshot({ path: path.join(output, 'provider-' + layout + '-' + width + '.png') });
        for (const button of [native, extension]) await button.evaluate(e => { e.disabled = true; });
        await page.waitForTimeout(150);
        await compare('disabled');
        for (const button of [native, extension]) await button.evaluate(e => { e.disabled = false; e.classList.add('is-playing'); });
        assert.ok(await native.isHidden() && await extension.isHidden(), 'provider class hides overlay');
        for (const button of [native, extension]) await button.evaluate(e => { e.classList.remove('is-playing'); e.hidden = true; });
        assert.ok(await native.isHidden() && await extension.isHidden(), 'provider hidden attribute hides overlay');
      }
    }
    assert.deepEqual(differences, [], 'extension must not override provider geometry or states');
    console.log('PASS: native and extension iframe styles identical across flex/absolute SVG layouts, 320/768 px, disabled and hidden states');
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
