'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { chromium } = require('./playwright');

async function main() {
  const project = path.resolve(__dirname, '..');
  const oldZip = path.resolve(project, '../KinoRoom-2.1.0.zip');
  const version = require('../manifest.json').version;
  const newZip = path.resolve(project, '../KinoRoom-' + version + '.zip');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-room-upgrade-'));
  const unpacked = path.join(tmp, 'extension');
  const profile = path.join(tmp, 'profile');
  let context;
  const install = zip => execFileSync('python', ['-m', 'zipfile', '-e', zip, unpacked]);
  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + unpacked, '--load-extension=' + unpacked]
    });
    return context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  }
  try {
    install(oldZip);
    let worker = await launch();
    const old = await worker.evaluate(async () => {
      const history = { '688': { id: '688', title: 'Тайная комната', type: 'film', year: 2002, position: 87, duration: 180, completed: false, seenAt: Date.now() } };
      const saved = { '689': { id: '689', title: 'Философский камень', type: 'film', year: 2001, addedAt: Date.now() } };
      await chrome.storage.local.set({ 'kr-history-v2': history, 'kr-saved-v2': saved, 'kr-test-setting': 'preserve' });
      return { id: chrome.runtime.id, version: chrome.runtime.getManifest().version, history, saved };
    });
    assert.equal(old.version, '2.1.0');
    await context.close();
    context = null;
    // Same unpacked path, same Chromium profile; no deletion of extension storage.
    fs.rmSync(unpacked, { recursive: true, force: true });
    for (const target of [...new Set(['2.2.0', '2.3.0', '2.4.0', '2.4.1', '2.4.2', version])]) {
      install(target === version ? newZip : path.resolve(project, '../KinoRoom-' + target + '.zip'));
      worker = await launch();
      const updated = await worker.evaluate(async () => ({
        id: chrome.runtime.id, version: chrome.runtime.getManifest().version,
        data: await chrome.storage.local.get(['kr-history-v2', 'kr-saved-v2', 'kr-test-setting'])
      }));
      assert.equal(updated.id, old.id);
      assert.equal(updated.version, target);
      assert.deepEqual(updated.data['kr-history-v2'], old.history);
      assert.deepEqual(updated.data['kr-saved-v2'], old.saved);
      assert.equal(updated.data['kr-test-setting'], 'preserve');
      if (target === '2.4.1' && target !== version) {
        await worker.evaluate(() => chrome.storage.local.set({ 'kr-view-settings-v1': { theater: true, advanced: false } }));
      }
      if (target !== version) {
        await context.close();
        context = null;
        fs.rmSync(unpacked, { recursive: true, force: true });
      }
    }
    const page = await context.newPage();
    await page.goto(new URL('/popup.html', worker.url()).href);
    await page.waitForFunction(() => document.getElementById('history-count')?.textContent === '1');
    assert.match(await page.locator('.entry').innerText(), /01:27/);
    await page.locator('[data-view="saved"]').click();
    assert.match(await page.locator('.entry').innerText(), /Философский камень/);
    if (['2.4.2', '2.4.3'].includes(version)) {
      await page.goto(new URL('/options.html', worker.url()).href);
      await page.waitForFunction(() => !document.getElementById('theater').disabled);
      assert.ok(await page.locator('#theater').isChecked(), 'pre-existing view preference survives upgrade');
      assert.ok(!(await page.locator('#advanced').isChecked()));
    }
    console.log('PASS: upgrade through prior ZIP releases to ' + version + ', same extension ID and profile, history/position/saved/settings preserved, popup reads old data');
  } finally {
    if (context) await context.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
